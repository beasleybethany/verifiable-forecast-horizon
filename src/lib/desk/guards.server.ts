// Loads the per-asset signal guards (active model, anomalies, drift, accuracy breaker, fee verification).
import { ASSETS } from "./assets";
import { accuracyBreaker, LIVE_ACCURACY, NO_GUARDS, type ActiveModel, type Guards } from "./forecast";
import { settledSignalOutcomes } from "./accuracy";
import { FEATURE_VERSION } from "./features";
import { isValidModelParams } from "./model";
import type { Admin } from "./server/admin";
import { kalshiGet } from "../kalshi.server";

// Fee schedule is checked against Kalshi's public series metadata, never private worker history.
let feeCache: { at: number; fees: Record<string, boolean> } | null = null;
let pendingFees: Promise<Record<string, boolean>> | null = null;
async function loadFeeVerification(afterMarketRead?: Promise<unknown>): Promise<Record<string, boolean>> {
  if (feeCache && Date.now() - feeCache.at < 10 * 60_000) return feeCache.fees;
  if (pendingFees) return pendingFees;
  // On a cold/expired cache, prioritize the current contract quote over
  // auxiliary fee metadata. Database safety checks can proceed independently.
  if (afterMarketRead) await afterMarketRead.catch(() => undefined);
  if (feeCache && Date.now() - feeCache.at < 10 * 60_000) return feeCache.fees;
  if (pendingFees) return pendingFees;
  const refresh = (async () => {
    const fees: Record<string, boolean> = {};
    await Promise.all(ASSETS.map(async (a) => {
      try {
        const r = await kalshiGet<{ series: { fee_type?: string; fee_multiplier?: number } }>(`/series/${a.series}`);
        fees[a.id] = r.body.series.fee_type === "quadratic" && Number(r.body.series.fee_multiplier) === 1;
      } catch { fees[a.id] = false; }
    }));
    feeCache = { at: Date.now(), fees };
    return fees;
  })();
  pendingFees = refresh;
  try { return await refresh; }
  finally { if (pendingFees === refresh) pendingFees = null; }
}

let cache: { at: number; guards: Record<string, Guards> } | null = null;
let refreshVersion = 0;

export async function loadGuards(admin: Admin, maxAgeMs = 15_000, afterMarketRead?: Promise<unknown>): Promise<Record<string, Guards>> {
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.guards;
  // A failed refresh must not leave an earlier snapshot available to later callers.
  cache = null;
  const version = ++refreshVersion;
  const [models, errors, drift, fees] = await Promise.all([
    admin.from("models").select("id, asset, version, feature_version, status, validated, params, metrics, trained_at").in("status", ["current_production", "experimental", "rejected"]).order("trained_at", { ascending: false }).limit(60),
    admin.from("error_logs").select("asset, category, message").eq("status", "open").eq("blocks_signals", true).limit(51),
    admin.from("drift_alerts").select("asset, kind, message").eq("active", true).limit(51),
    loadFeeVerification(afterMarketRead),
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
    const pick = prod ?? latest;
    const model: ActiveModel | null = pick && pick.feature_version === FEATURE_VERSION && isValidModelParams(pick.params)
      ? { id: pick.id, version: pick.version, status: pick.status, validated: pick.validated, params: pick.params, brier: (pick.metrics as { modelBrier?: number } | null)?.modelBrier ?? null }
      : null;
    const gateReason = (latest?.metrics as { gateReasons?: string[] } | null)?.gateReasons?.[0];
    const modelNote = a.kind === "commodity"
      ? "no spot feed connected for training"
      : pick && !model ? "Stored model metadata or calibration invalid — awaiting retrain"
      : prod && prod.validated ? `${prod.version} passed walk-forward validation`
      : latest ? `latest candidate ${latest.version} ${latest.status}${gateReason ? `: ${gateReason}` : ""}`
      : "collecting price history and settled Kalshi windows for the first model";
    const err = (errors.data ?? []).find((e) => e.asset === a.id || e.asset == null);
    const dr = (drift.data ?? []).find((d) => d.asset === a.id && d.kind !== "accuracy_breaker");
    const br = accuracyBreaker(outcomesByAsset.get(a.id) ?? []);
    out[a.id] = {
      ...NO_GUARDS,
      model,
      modelRejected: !!pick && !model,
      modelNote,
      blockingError: err ? `${err.category}: ${err.message}` : null,
      driftAlert: dr ? dr.message : null,
      accuracyBreaker: br.tripped ? `${((br.accuracy ?? 0) * 100).toFixed(1)}% over last ${br.n} settled signals (< 50%)` : null,
      feeVerified: fees[a.id] === true,
    };
  }
  if (version === refreshVersion) cache = { at: Date.now(), guards: out };
  return out;
}
