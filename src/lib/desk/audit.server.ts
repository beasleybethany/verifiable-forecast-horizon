// Self-audit: fee verification, stale data, worker heartbeat, timestamp/duplicate invariants, settlement-vs-spot
// mismatch, calibration drift, live-accuracy breaker and automatic rollback. Every closed issue carries evidence.
import { ASSETS } from "./assets";
import { accuracyBreaker } from "./forecast";
import { checkpointCoverage } from "./audit-checks";
import { kalshiGet } from "../kalshi.server";
import { pool } from "./pool";
import { asJson, iso, logChecks, type Admin, type Check } from "./server/admin";

const DRIFT = { minSamples: 50, raise: 0.03, clear: 0.015 } as const;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");

export async function runAudit(admin: Admin, now: number) {
  const checks: Check[] = [];
  const fees: Record<string, boolean> = {};

  // 1. Fee schedule verification from each series' official metadata.
  const fr = await pool(ASSETS, 6, (a) => kalshiGet<{ series: { fee_type?: string; fee_multiplier?: number } }>(`/series/${a.series}`));
  fr.forEach((r, i) => {
    const a = ASSETS[i]!;
    if (r.status !== "fulfilled") return; // unknown this run; leave previous state
    const s = r.value.body.series;
    const ok = s.fee_type === "quadratic" && Number(s.fee_multiplier) === 1;
    fees[a.id] = ok;
    checks.push({ fingerprint: `fee_schedule:${a.id}`, ok, category: "fee_anomaly", severity: "high", asset: a.id, blocks: true,
      message: `${a.series} fee schedule changed (type ${s.fee_type}, multiplier ${s.fee_multiplier}); using $0.02 default allowance and blocking signals`,
      evidence: { fee_type: s.fee_type, fee_multiplier: s.fee_multiplier, checked_at: iso(now) } });
  });

  const [bounds, runs, recent, wins, models, alerts] = await Promise.all([
    admin.rpc("ingest_bounds"),
    admin.from("worker_runs").select("task, started_at, ok").order("started_at", { ascending: false }).limit(60),
    admin.from("records").select("ticker, minute, asset, missed, scheduled_at, captured_at").gte("captured_at", iso(now - 3600_000)).limit(2000),
    admin.from("kalshi_windows").select("ticker, asset, close_time, expiration_value, strike").gte("close_time", iso(now - 3 * 3600_000)).lt("close_time", iso(now - 10 * 60_000)).not("expiration_value", "is", null).limit(200),
    admin.from("models").select("id, asset, version, status, validated, metrics").in("status", ["current_production", "previous_production"]),
    admin.from("drift_alerts").select("id, asset, kind, model_id").eq("active", true),
  ]);

  // 2. Stale candles (training data) per asset.
  const cb = ((bounds.data ?? {}) as { candles?: Record<string, { max: string }> }).candles ?? {};
  for (const a of CRYPTO) {
    const max = cb[a.id]?.max ? Date.parse(cb[a.id]!.max) : null;
    const age = max == null ? null : (now - max) / 60_000;
    checks.push({ fingerprint: `stale_candles:${a.id}`, ok: age != null && age < 15, category: "stale_data", severity: "medium", asset: a.id,
      message: `Newest stored ${a.id} candle is ${age == null ? "missing" : `${age.toFixed(0)} min old`}`, repair: "Ingest re-fetches every minute", evidence: { newest: cb[a.id]?.max ?? null } });
  }

  // 3. Background worker heartbeat.
  for (const task of ["checkpoint", "settle", "ingest"]) {
    const last = (runs.data ?? []).find((r) => r.task === task && r.ok);
    const age = last ? (now - Date.parse(last.started_at)) / 1000 : null;
    checks.push({ fingerprint: `worker_stale:${task}`, ok: age != null && age < 180, category: "worker", severity: "medium",
      message: `Background ${task} job ${age == null ? "has not run successfully yet" : `last succeeded ${Math.round(age)}s ago`}`, repair: "Scheduler retries every minute", evidence: { last: last?.started_at ?? null } });
  }

  // 4. Timestamp, missed-share and duplicate invariants on the last hour of checkpoints.
  const rows = recent.data ?? [];
  const late = rows.filter((r) => !r.missed && Date.parse(r.captured_at) - Date.parse(r.scheduled_at) > 5000);
  checks.push({ fingerprint: "timestamp_anomaly", ok: late.length === 0, category: "stale_timestamp", severity: "medium",
    message: `${late.length} checkpoint(s) marked on-time but captured after the 5s grace`, evidence: { examples: late.slice(0, 5), checked: rows.length } });
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(`${r.ticker}:${r.minute}`, (seen.get(`${r.ticker}:${r.minute}`) ?? 0) + 1);
  const dups = [...seen.entries()].filter(([, n]) => n > 1);
  checks.push({ fingerprint: "duplicate_records", ok: dups.length === 0, category: "duplicate_records", severity: "high", blocks: true,
    message: `${dups.length} duplicate checkpoint key(s) in the last hour`, evidence: { duplicates: dups.slice(0, 10), checked: rows.length } });
  for (const a of CRYPTO) {
    const mine = rows.filter((r) => r.asset === a.id);
    const missed = mine.filter((r) => r.missed).length;
    const coverage = checkpointCoverage(missed, mine.length);
    checks.push({ fingerprint: `missed_checkpoints:${a.id}`, ok: coverage.ok, category: "missed_checkpoints", severity: "medium", asset: a.id,
      message: coverage.insufficient
        ? `${coverage.total}/${coverage.minimum} minimum ${a.id} checkpoint records available; coverage is unknown`
        : `${coverage.missed}/${coverage.total} ${a.id} checkpoints missed in the last hour`,
      repair: "Scheduler captures the next mark",
      evidence: { missed: coverage.missed, total: coverage.total, minimum: coverage.minimum, insufficient: coverage.insufficient } });
  }

  // 5. Official settlement index vs independent Coinbase close (settlement mismatch).
  const wl = wins.data ?? [];
  if (wl.length) {
    const times = [...new Set(wl.map((w) => iso(Date.parse(w.close_time) - 60_000)))];
    const { data: cs } = await admin.from("candles").select("asset, t, c").eq("source", "coinbase").in("t", times).limit(2000);
    for (const a of CRYPTO) {
      const mine = wl.filter((w) => w.asset === a.id).map((w) => {
        const c = (cs ?? []).find((x) => x.asset === a.id && Date.parse(x.t) === Date.parse(w.close_time) - 60_000);
        return c ? { ticker: w.ticker, official: w.expiration_value!, coinbase: c.c, devPct: (Math.abs(c.c - w.expiration_value!) / w.expiration_value!) * 100 } : null;
      }).filter((x): x is NonNullable<typeof x> => !!x);
      if (!mine.length) continue;
      const bad = mine.filter((m) => m.devPct > 0.35);
      checks.push({ fingerprint: `settlement_mismatch:${a.id}`, ok: bad.length === 0, category: "settlement_mismatch", severity: "high", asset: a.id, blocks: true,
        message: `${bad.length}/${mine.length} recent ${a.id} official settlement values deviate >0.35% from the Coinbase close`, evidence: { compared: mine.slice(0, 8), bad: bad.slice(0, 5) } });
    }
  }

  // 6. Calibration drift + live accuracy breaker on current production models; automatic rollback.
  const prod = (models.data ?? []).filter((m) => m.status === "current_production");
  const active = alerts.data ?? [];
  const events: Record<string, unknown>[] = [];
  let rollbacks = 0;
  if (prod.length) {
    const { data: live } = await admin.from("records").select("asset, model_id, signal, side, official_result, official_direction, p_up_calibrated, settled_at")
      .in("model_id", prod.map((m) => m.id)).eq("missed", false).not("official_direction", "is", null).order("settled_at", { ascending: false }).limit(3000);
    for (const m of prod) {
      const mine = (live ?? []).filter((r) => r.model_id === m.id && r.p_up_calibrated != null).slice(0, 100);
      const liveBrier = mine.length ? mine.reduce((s, r) => s + (r.p_up_calibrated! - (r.official_direction === "UP" ? 1 : 0)) ** 2, 0) / mine.length : null;
      const valBrier = (m.metrics as { modelBrier?: number } | null)?.modelBrier ?? null;
      const driftOpen = active.find((a) => a.asset === m.asset && a.kind === "calibration_drift");
      if (liveBrier != null && valBrier != null && mine.length >= DRIFT.minSamples) {
        const metric = { liveBrier, valBrier, n: mine.length, model: m.version };
        if (!driftOpen && liveBrier > valBrier + DRIFT.raise) {
          await admin.from("drift_alerts").insert({ asset: m.asset, model_id: m.id, kind: "calibration_drift", message: `Live Brier ${liveBrier.toFixed(4)} vs validated ${valBrier.toFixed(4)} over ${mine.length} checkpoints`, metric: asJson(metric) });
          events.push({ asset: m.asset, model_id: m.id, event: "drift_detected", reason: `Live Brier ${liveBrier.toFixed(4)} exceeds validation ${valBrier.toFixed(4)} + ${DRIFT.raise}`, evidence: asJson(metric) });
        } else if (driftOpen && liveBrier <= valBrier + DRIFT.clear) {
          await admin.from("drift_alerts").update({ active: false, cleared_at: iso(now), clear_evidence: asJson(metric) }).eq("id", driftOpen.id);
        }
      }
      const signals = (live ?? []).filter((r) => r.model_id === m.id && r.signal.startsWith("ENTER")).reverse().map((r) => r.side === r.official_result);
      const br = accuracyBreaker(signals);
      const brOpen = active.find((a) => a.asset === m.asset && a.kind === "accuracy_breaker");
      if (br.tripped && !brOpen) {
        await admin.from("drift_alerts").insert({ asset: m.asset, model_id: m.id, kind: "accuracy_breaker", message: `Live accuracy ${((br.accuracy ?? 0) * 100).toFixed(1)}% over last ${br.n} settled signals`, metric: asJson(br) });
      } else if (!br.tripped && brOpen && brOpen.model_id !== m.id) {
        await admin.from("drift_alerts").update({ active: false, cleared_at: iso(now), clear_evidence: asJson({ reason: "new production model", model: m.version, ...br }) }).eq("id", brOpen.id);
      }
      // Automatic rollback to the previous validated production model when drift is confirmed.
      const driftNow = driftOpen || (liveBrier != null && valBrier != null && mine.length >= DRIFT.minSamples && liveBrier > valBrier + DRIFT.raise);
      const prev = (models.data ?? []).find((x) => x.asset === m.asset && x.status === "previous_production" && x.validated);
      if (driftNow && prev) {
        const t = iso(now);
        await admin.from("models").update({ status: "rejected", status_changed_at: t, notes: "Rolled back automatically after calibration drift" }).eq("id", m.id);
        await admin.from("models").update({ status: "current_production", status_changed_at: t, promoted_at: t }).eq("id", prev.id);
        events.push({ asset: m.asset, model_id: prev.id, event: "rolled_back", reason: `Calibration drift on ${m.version}; restored ${prev.version}` });
        rollbacks++;
      }
    }
  }
  if (events.length) await admin.from("model_events").insert(events as never);
  await logChecks(admin, checks);
  return { checks: checks.length, failing: checks.filter((c) => !c.ok).map((c) => c.fingerprint), fees, rollbacks };
}
