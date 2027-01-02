// Loads the per-asset signal guards (active model, anomalies, drift, accuracy breaker, fee verification).
import { ASSETS, ASSET_IDS, type AssetId } from "./assets";
import { accuracyBreaker, LIVE_ACCURACY, NO_GUARDS, type ActiveModel, type Guards } from "./forecast";
import { settledSignalOutcomes } from "./accuracy";
import { FEATURE_VERSION } from "./features";
import { isValidModelParams } from "./model";
import type { Admin } from "./server/admin";
import { kalshiGet, kalshiPublicCooldownMs } from "../kalshi.server";

// Fee evidence is independent per series. Verified metadata retains the existing
// ten-minute lifetime; a transient failure is not a receipt of current metadata.
const FEE_TTL_MS = 10 * 60_000;
const FEE_FAILURE_RETRY_MS = 30_000;
const MAX_FEE_READS = 5;
const feeCache = new Map<AssetId, { verified: boolean; expiresAt: number }>();
const pendingFees = new Map<AssetId, Promise<boolean>>();
let activeFeeReads = 0;
const feeQueue: Array<() => void> = [];

async function withFeeSlot<T>(read: () => Promise<T>): Promise<T> {
  if (activeFeeReads < MAX_FEE_READS) activeFeeReads++;
  else await new Promise<void>(resolve => feeQueue.push(resolve));
  try { return await read(); }
  finally {
    const next = feeQueue.shift();
    if (next) next();
    else activeFeeReads--;
  }
}

function cachedFee(id: AssetId): boolean | undefined {
  const found = feeCache.get(id);
  return found && Date.now() < found.expiresAt ? found.verified : undefined;
}

async function readSeriesFee(asset: (typeof ASSETS)[number]): Promise<boolean> {
  const cached = cachedFee(asset.id);
  if (cached !== undefined) return cached;
  const pending = pendingFees.get(asset.id);
  if (pending) return pending;
  if (kalshiPublicCooldownMs() > 0) return false;
  const request = withFeeSlot(async () => {
    // The provider can enter cooldown while this series is waiting for a slot.
    if (kalshiPublicCooldownMs() > 0) return false;
    try {
      const r = await kalshiGet<{ series: { fee_type?: string; fee_multiplier?: number } }>(`/series/${asset.series}`);
      const meta = r.body.series;
      const verified = meta.fee_type === "quadratic" && Number(meta.fee_multiplier) === 1;
      const complete = typeof meta.fee_type === "string" && meta.fee_type.length > 0 &&
        meta.fee_multiplier != null && Number.isFinite(Number(meta.fee_multiplier));
      feeCache.set(asset.id, { verified, expiresAt: Date.now() + (complete ? FEE_TTL_MS : FEE_FAILURE_RETRY_MS) });
      return verified;
    } catch {
      feeCache.set(asset.id, { verified: false, expiresAt: Date.now() + FEE_FAILURE_RETRY_MS });
      return false;
    }
  });
  pendingFees.set(asset.id, request);
  try { return await request; }
  finally { if (pendingFees.get(asset.id) === request) pendingFees.delete(asset.id); }
}

async function loadFeeVerification(scope: readonly AssetId[], afterMarketRead?: Promise<unknown>): Promise<Record<string, boolean>> {
  const assets = ASSETS.filter(a => scope.includes(a.id));
  // Cold/expired public fee reads follow the quote request; fresh receipts
  // can be used immediately. Neither extends the quote's own lifetime.
  if (afterMarketRead && assets.some(a => cachedFee(a.id) === undefined)) await afterMarketRead.catch(() => undefined);
  return Object.fromEntries(await Promise.all(assets.map(async a => [a.id, await readSeriesFee(a)] as const)));
}

let cache: { at: number; guards: Record<string, Guards> } | null = null;
let refreshVersion = 0;

export async function loadGuards(admin: Admin, maxAgeMs = 15_000, afterMarketRead?: Promise<unknown>, scope: readonly AssetId[] = ASSET_IDS): Promise<Record<string, Guards>> {
  const [safety, fees] = await Promise.all([
    loadSafetyGuards(admin, maxAgeMs),
    loadFeeVerification(scope, afterMarketRead),
  ]);
  // The shared safety cache never holds scoped or expired fee evidence.
  return Object.fromEntries(ASSET_IDS.map(id => [id, { ...NO_GUARDS, ...safety[id], feeVerified: fees[id] === true && cachedFee(id) === true }]));
}

async function loadSafetyGuards(admin: Admin, maxAgeMs: number): Promise<Record<string, Guards>> {
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.guards;
  // A failed refresh must not leave an earlier snapshot available to later callers.
  cache = null;
  const version = ++refreshVersion;
  const [models, errors, drift] = await Promise.all([
    admin.from("models").select("id, asset, version, feature_version, status, validated, params, metrics, trained_at").in("status", ["current_production", "experimental", "rejected"]).order("trained_at", { ascending: false }).limit(60),
    admin.from("error_logs").select("asset, category, message").eq("status", "open").eq("blocks_signals", true).limit(51),
    admin.from("drift_alerts").select("asset, kind, message").eq("active", true).limit(51),
  ]);
  for (const [name, result] of [["models", models], ["blocking anomalies", errors], ["drift", drift]] as const) {
    if (result.error || !result.data) throw new Error(`Guard lookup unavailable: ${name}`);
  }
  if (errors.data!.length > 50 || drift.data!.length > 50) {
    throw new Error("Guard lookup incomplete: blocking anomaly or drift result limit exceeded");
  }
  const signalOutcomes = await Promise.all(ASSETS.map(async (asset) => {
    const prod = (models.data ?? []).find((model) => model.asset === asset.id && model.status === "current_production");
    if (!prod) return [asset.id, [] as boolean[]] as const;
    const result = await admin.from("records")
      .select("kind, missed, signal, side, official_result, settled_at")
      .eq("asset", asset.id)
      .eq("model_id", prod.id)
      .eq("kind", "prediction")
      .eq("missed", false)
      .in("signal", ["ENTER YES", "ENTER NO"])
      .in("official_result", ["YES", "NO"])
      .not("settled_at", "is", null)
      .order("settled_at", { ascending: false })
      .limit(LIVE_ACCURACY.window);
    if (result.error || !result.data) throw new Error(`Guard lookup unavailable: ${asset.id} settled outcomes`);
    return [asset.id, settledSignalOutcomes(result.data)] as const;
  }));
  const outcomesByAsset = new Map(signalOutcomes);
  const out: Record<string, Guards> = {};
  for (const a of ASSETS) {
    const list = (models.data ?? []).filter((m) => m.asset === a.id);
    const prod = list.find((m) => m.status === "current_production");
    const latest = list[0];
    // Do not serialize or score experimental/rejected parameters in production.
    // Keep their status visible as metadata, but reserve the model slot for a
    // validated incumbent whose exact persisted parameters pass integrity checks.
    const validProd = prod && prod.feature_version === FEATURE_VERSION && isValidModelParams(prod.params);
    const model: ActiveModel | null = validProd && prod.validated === true && isValidModelParams(prod.params)
      ? { id: prod.id, version: prod.version, status: prod.status, validated: true, params: prod.params, brier: (prod.metrics as { modelBrier?: number } | null)?.modelBrier ?? null }
      : null;
    const gateReason = (latest?.metrics as { gateReasons?: string[] } | null)?.gateReasons?.[0];
    const modelNote = a.kind === "commodity"
      ? "no spot feed connected for training"
      : prod && !validProd ? "Stored model metadata or calibration invalid — awaiting retrain"
      : model ? `${model.version} passed walk-forward validation`
      : latest ? `latest candidate ${latest.version} ${latest.status}${gateReason ? `: ${gateReason}` : ""}`
      : "collecting price history and settled Kalshi windows for the first model";
    const err = (errors.data ?? []).find((e) => e.asset === a.id || e.asset == null);
    const dr = (drift.data ?? []).find((d) => d.asset === a.id && d.kind !== "accuracy_breaker");
    const br = accuracyBreaker(outcomesByAsset.get(a.id) ?? []);
    out[a.id] = {
      ...NO_GUARDS,
      model,
      modelRejected: !!prod && !validProd,
      modelNote,
      blockingError: err ? `${err.category}: ${err.message}` : null,
      driftAlert: dr ? dr.message : null,
      accuracyBreaker: br.tripped ? `${((br.accuracy ?? 0) * 100).toFixed(1)}% over last ${br.n} settled signals (< 50%)` : null,
      feeVerified: false,
    };
  }
  if (version === refreshVersion) cache = { at: Date.now(), guards: out };
  return out;
}
