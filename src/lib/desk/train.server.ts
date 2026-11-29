// Trains, walk-forward validates and (only if the promotion gate passes) promotes one asset's model per run.
import { ASSETS } from "./assets";
import { MARKS } from "./forecast";
import { buildFeatures, fillGaps, FEATURE_VERSION, LOOKBACK_BARS, type Bar } from "./features";
import { walkForward, MODEL_CONFIG, type Sample } from "./model";
import { HISTORY_DAYS } from "./ingest.server";
import { closedMinuteEnd, hasFreshClosedCandle } from "./history-recovery";
import { pool } from "./pool";
import { completeTrainingRows } from "./training-read-integrity";
import { asJson, iso, type Admin } from "./server/admin";

const RETRAIN_MS = 6 * 3600_000;
const RETRY_MS = 30 * 60_000;

async function loadCandles(admin: Admin, asset: string, from: number, to: number): Promise<Bar[]> {
  const { count, error: countError } = await admin.from("candles").select("t", { count: "exact", head: true }).eq("asset", asset).eq("source", "coinbase").gte("t", iso(from)).lt("t", iso(to));
  if (countError) throw new Error("Historical training count failed");
  if (count == null || !Number.isSafeInteger(count) || count < 0) throw new Error("Historical training count unavailable");
  const pages = Math.ceil(count / 1000);
  const res = await pool(Array.from({ length: pages }, (_, i) => i), 6, async (i) => {
    const { data, error } = await admin.from("candles").select("t, o, h, l, c, v").eq("asset", asset).eq("source", "coinbase").gte("t", iso(from)).lt("t", iso(to)).order("t").range(i * 1000, i * 1000 + 999);
    if (error) throw new Error(error.message);
    if (data == null) throw new Error("Historical training page missing");
    return data;
  });
  const rows = completeTrainingRows(res, count, 1000, (row) => Date.parse(row.t));
  const bars = rows.map((r) => ({ t: Date.parse(r.t), o: r.o, h: r.h, l: r.l, c: r.c, v: r.v })).sort((a, b) => a.t - b.t);
  const dedup = bars.filter((b, i) => i === 0 || b.t !== bars[i - 1]!.t);
  return fillGaps(dedup).bars;
}

export async function buildSamples(admin: Admin, asset: string, now: number) {
  const from = now - HISTORY_DAYS * 86400_000;
  const { data: wins, error } = await admin.from("kalshi_windows").select("ticker, open_time, close_time, strike, result, yes_direction").eq("asset", asset).gte("close_time", iso(from)).lt("close_time", iso(now)).order("close_time").limit(1000);
  if (error) throw new Error(error.message);
  const bars = await loadCandles(admin, asset, from - (LOOKBACK_BARS + 20) * 60_000, closedMinuteEnd(now));
  if (!hasFreshClosedCandle(bars.at(-1)?.t, now)) throw new Error(`Training blocked: stale or unavailable closed Coinbase candles for ${asset}`);
  const idx = new Map(bars.map((b, i) => [b.t, i]));
  const samples: Sample[] = [];
  let excluded = 0;
  for (const w of wins ?? []) {
    if (w.strike == null || !w.yes_direction || (w.result !== "yes" && w.result !== "no")) { excluded += MARKS.length; continue; }
    const open = Date.parse(w.open_time);
    const close = Date.parse(w.close_time);
    const up = (w.result === "yes") === (w.yes_direction === "UP") ? 1 : 0;
    for (const m of MARKS) {
      const lastBar = open + m * 60_000 - 60_000;
      const i = idx.get(lastBar);
      if (i == null || i + 1 < LOOKBACK_BARS) { excluded++; continue; }
      const slice = bars.slice(i + 1 - LOOKBACK_BARS, i + 1);
      const fr = buildFeatures({ bars: slice, price: slice[slice.length - 1]!.c, strike: w.strike, remMin: 15 - m });
      if (!fr.ok) { excluded++; continue; }
      samples.push({ key: close, t: open + m * 60_000, x: fr.f.x, y: up as 0 | 1, baseP: fr.f.baseP, sigma: fr.f.sigma, vol30: fr.f.vol30 });
    }
  }
  return { samples, excluded, windows: wins?.length ?? 0, from, bars: bars.length };
}

export async function runTrain(admin: Admin, now: number, force?: string) {
  const { data: models } = await admin.from("models").select("id, asset, version, status, trained_at, metrics, promoted_at").order("trained_at", { ascending: false }).limit(200);
  const { data: drift } = await admin.from("drift_alerts").select("asset").eq("active", true);
  const driftAssets = new Set((drift ?? []).map((d) => d.asset));
  const due = ASSETS.filter((a) => a.kind === "crypto").map((a) => {
    const latest = (models ?? []).find((m) => m.asset === a.id);
    const age = latest ? now - Date.parse(latest.trained_at) : Infinity;
    const hasProd = (models ?? []).some((m) => m.asset === a.id && m.status === "current_production");
    const wait = driftAssets.has(a.id) ? RETRY_MS : hasProd ? RETRAIN_MS : RETRY_MS;
    return { a, age, isDue: age >= wait };
  }).filter((x) => x.isDue || x.a.id === force).sort((x, y) => y.age - x.age);
  const pick = due[0]?.a;
  if (!pick) return { trained: null as string | null, note: "no asset due" };

  const built = await buildSamples(admin, pick.id, now);
  const wf = walkForward(built.samples);
  if (!wf.ok || !wf.final) {
    // Not enough history: record the honest status without creating a model row.
    await admin.from("model_events").insert({ asset: pick.id, event: "skipped", reason: wf.reason ?? "insufficient data", evidence: asJson({ samples: built.samples.length, excluded: built.excluded, windows: built.windows, bars: built.bars }) });
    return { trained: pick.id, note: wf.reason };
  }
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const version = `lr-iso-${pick.id}-${stamp}`;
  const metrics = {
    modelBrier: wf.modelBrier, baselineBrier: wf.baselineBrier, brierImprovement: wf.brierImprovement,
    modelLogloss: wf.modelLogloss, baselineLogloss: wf.baselineLogloss, eceModel: wf.calibration.eceModel, eceBaseline: wf.calibration.eceBaseline,
    falseSignal: wf.falseSignal, gateReasons: wf.gateReasons, paperPnl: "not evaluated out-of-sample: historical Kalshi asks are not stored; checked live by the accuracy breaker",
    C: MODEL_CONFIG.C, folds: MODEL_CONFIG.folds,
  };
  const prod = (models ?? []).find((m) => m.asset === pick.id && m.status === "current_production");
  const prev = (models ?? []).find((m) => m.asset === pick.id && m.status === "previous_production");
  const prodImprovement = (prod?.metrics as { brierImprovement?: number } | null)?.brierImprovement ?? -Infinity;
  const prodFresh = prod && now - Date.parse(prod.trained_at) < 24 * 3600_000 && !driftAssets.has(pick.id);
  const promote = wf.passed && (!prodFresh || wf.brierImprovement >= prodImprovement);
  const status = !wf.passed ? "rejected" : promote ? "experimental" : "experimental";
  const { data: ins, error } = await admin.from("models").insert({
    asset: pick.id, version, feature_version: FEATURE_VERSION, status, validated: wf.passed,
    train_start: iso(built.samples[0]?.t ?? built.from), train_end: iso(built.samples.at(-1)?.t ?? now), n_samples: built.samples.length,
    params: asJson(wf.final), metrics: asJson(metrics),
    notes: wf.passed ? (promote ? "Passed gate; promoted" : "Passed gate; kept as experimental shadow (current production is fresher and stronger)") : `Rejected: ${wf.gateReasons.join("; ")}`,
  }).select("id").single();
  if (error || !ins) throw new Error(`model insert: ${error?.message}`);
  await admin.from("validation_runs").insert({
    model_id: ins.id, asset: pick.id, n_samples: built.samples.length, n_excluded: built.excluded, folds: asJson(wf.folds),
    model_brier: wf.modelBrier, baseline_brier: wf.baselineBrier, model_logloss: wf.modelLogloss, baseline_logloss: wf.baselineLogloss,
    brier_improvement: wf.brierImprovement, calibration: asJson(wf.calibration), false_signal_model: wf.falseSignal.model.rate, false_signal_baseline: wf.falseSignal.baseline.rate,
    passed: wf.passed, gate_reasons: wf.gateReasons,
  });
  const events: Record<string, unknown>[] = [{ asset: pick.id, model_id: ins.id, event: wf.passed ? "validated" : "rejected", reason: wf.passed ? `Beat Φ(z) baseline by ${wf.brierImprovement.toFixed(4)} Brier out-of-sample` : wf.gateReasons.join("; "), evidence: asJson(metrics) }];
  if (promote) {
    const t = iso(now);
    if (prev) { await admin.from("models").update({ status: "retired", status_changed_at: t }).eq("id", prev.id); events.push({ asset: pick.id, model_id: prev.id, event: "retired", reason: `Replaced as rollback target by ${prod?.version ?? "new model"}` }); }
    if (prod) { await admin.from("models").update({ status: "previous_production", status_changed_at: t }).eq("id", prod.id); events.push({ asset: pick.id, model_id: prod.id, event: "demoted", reason: `Kept as rollback target; superseded by ${version}` }); }
    await admin.from("models").update({ status: "current_production", promoted_at: t, status_changed_at: t }).eq("id", ins.id);
    events.push({ asset: pick.id, model_id: ins.id, event: "promoted", reason: `${version} is now production${prod ? ` (previous: ${prod.version})` : ""}` });
  }
  await admin.from("model_events").insert(events as never);
  return { trained: pick.id, version, passed: wf.passed, promoted: promote, samples: built.samples.length, improvement: wf.brierImprovement };
}
