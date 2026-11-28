// Loads the per-asset signal guards (active model, anomalies, drift, accuracy breaker, fee verification).
import { ASSETS } from "./assets";
import { accuracyBreaker, LIVE_ACCURACY, NO_GUARDS, type ActiveModel, type Guards } from "./forecast";
import { settledSignalOutcomes } from "./accuracy";
import { isValidModelParams } from "./model";
import { FEATURE_VERSION } from "./features";
import { readFeeAudit } from "./fee-audit";
import type { Admin } from "./server/admin";

let cache: { at: number; feeAuditExpiresAt: number | null; guards: Record<string, Guards> } | null = null;

export async function loadGuards(admin: Admin, maxAgeMs = 15_000): Promise<Record<string, Guards>> {
  if (cache && Date.now() - cache.at < maxAgeMs &&
      (cache.feeAuditExpiresAt === null || Date.now() < cache.feeAuditExpiresAt)) return cache.guards;
  // A failed refresh must not leave an older verified snapshot available to later callers.
  cache = null;
  const [models, errors, drift, audit] = await Promise.all([
    admin.from("models").select("id, asset, version, feature_version, status, validated, params, metrics, trained_at").in("status", ["current_production", "experimental", "rejected"]).order("trained_at", { ascending: false }).limit(60),
    admin.from("error_logs").select("asset, category, message").eq("status", "open").eq("blocks_signals", true).limit(51),
    admin.from("drift_alerts").select("asset, kind, message").eq("active", true).limit(51),
    admin.from("worker_runs").select("started_at, finished_at, ok, steps").eq("task", "audit").order("started_at", { ascending: false }).order("id", { ascending: false }).limit(1),
  ]);
  for (const [name, result] of [["models", models], ["blocking anomalies", errors], ["drift", drift], ["audit", audit]] as const) {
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
  const { fees, expiresAt } = readFeeAudit(audit.data?.[0], Date.now());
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
  cache = { at: Date.now(), feeAuditExpiresAt: expiresAt, guards: out };
  return out;
}
