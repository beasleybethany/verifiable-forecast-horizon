// Records checkpoint predictions server-side at the documented 3, 6, 9 and 12 minute marks with full evidence.
import { getAsset } from "./assets";
import { recordedSpotFaults, recordedFeedFaultLabel } from "./feed-health";
import { classifyCheckpointCapture } from "./checkpoint-status";
import { DEFAULT_CONFIG, MARKS, dueMark, dueMarksForCapture, forecast, hasFreshMarketQuote, type Guards } from "./forecast";
import type { MarketView } from "./types";
import { serverEvidence, type Evidence } from "../spot.server";
import { pool } from "./pool";
import { iso, type Admin, type Check } from "./server/admin";
import { buildMinuteSignals, type MinuteSignal } from "./minute-signals";

import { captureGraceMs, PAPER_ENTRY_MINUTE } from "./paper-schedule";

// Leave 700ms for completion bookkeeping while respecting the existing 5s gate.
const CHECKPOINT_DEADLINE_RESERVE_MS = 700;
const done = new Set<string>(); // isolate-local optimization only; the unique constraint is the source of truth

export async function recordCheckpoints(admin: Admin, views: MarketView[], now: number, guards: Record<string, Guards>, scheduledMinute?: number, paperOnly = false, targetAt?: number): Promise<{ written: number; checks: Check[]; quality: number; minuteSignals?: MinuteSignal[] | undefined }> {
  const checks: Check[] = [];
  for (const v of views) {
    checks.push({ fingerprint: `contract_parse:${v.asset}`, ok: v.mappingVerified, category: "contract_parse", severity: "high", asset: v.asset, blocks: true,
      message: `${v.ticker}: ${v.verificationNote}`, evidence: { ticker: v.ticker, rules_sha256: v.rulesSha256, note: v.verificationNote } });
  }
  const live = views.filter((v) => v.mappingVerified && getAsset(v.asset).kind === "crypto");
  const marks: readonly number[] = paperOnly ? [...MARKS, PAPER_ENTRY_MINUTE] : MARKS;
  const kindOf = (minute: number) => paperOnly && minute === PAPER_ENTRY_MINUTE ? "paper" : "prediction";
  const graceOf = (minute: number) => captureGraceMs(kindOf(minute) === "paper");
  const markKey = (ticker: string, minute: number, kind: string) => `${ticker}:${kind}:${minute}`;
  const dueOf = (v: MarketView, at: number) => marks.map((minute) => ({ minute, d: dueMark(v.windowStart, minute, at, graceOf(minute)) })).filter((x) => x.d && (targetAt === undefined || x.d.scheduledAt === targetAt) && !done.has(markKey(v.ticker, x.minute, kindOf(x.minute))));
  let candidates = live.filter((v) => dueOf(v, now).length);
  if (!candidates.length && scheduledMinute === undefined) return { written: 0, checks, quality: 0 };
  // Freeze due marks before the database lookup and evidence requests. A later mark
  // must never be graded with evidence sampled before that mark became due.
  const dueMinutesAtStart = new Map(candidates.map((v) => [v.ticker, dueOf(v, now).map((x) => x.minute)]));
  if (candidates.length) {
    const query = admin.from("records").select("ticker, minute, kind").in("ticker", candidates.map((v) => v.ticker));
    const { data: existing, error: lookupError } = await (paperOnly ? query.in("kind", ["paper", "prediction"]) : query.eq("kind", "prediction"));
    if (lookupError) throw new Error(`checkpoint lookup: ${lookupError.message}`);
    if (!existing) throw new Error("checkpoint lookup: missing result");
    for (const r of existing) done.add(markKey(r.ticker, r.minute, r.kind ?? "prediction"));
    candidates = candidates.filter((v) => dueOf(v, now).length);
  }
  if (!candidates.length && scheduledMinute === undefined) return { written: 0, checks, quality: 0 };

  const dueEvidence = candidates.filter((v) => (dueMinutesAtStart.get(v.ticker) ?? []).some((minute) => !dueMark(v.windowStart, minute, now, graceOf(minute))!.missed));
  // Scheduled minute snapshots share the checkpoint provider requests.
  const minuteEvidence = scheduledMinute === undefined ? [] : live.filter(v => v.windowStart <= now && now < v.windowEnd);
  const needEvidence = [...new Map([...dueEvidence, ...minuteEvidence].map(v => [v.asset, v])).values()];
  const ev = new Map<string, Evidence>();
  const captureStartedAt = new Map<string, number>();
  const res = await pool(needEvidence, 2, (v) => {
    const startedAt = Date.now();
    captureStartedAt.set(v.asset, startedAt);
    const canonical = (dueMinutesAtStart.get(v.ticker) ?? []).flatMap(minute => {
      const d = dueMark(v.windowStart, minute, now, graceOf(minute));
      return kindOf(minute) === "prediction" && d && !d.missed ? [d.scheduledAt + captureGraceMs(false) - CHECKPOINT_DEADLINE_RESERVE_MS] : [];
    });
    const deadlineAt = canonical.length ? Math.min(...canonical) : undefined;
    return serverEvidence(getAsset(v.asset), now, deadlineAt);
  });
  res.forEach((r, i) => {
    const asset = needEvidence[i]!.asset;
    const startedAt = captureStartedAt.get(asset) ?? now;
    if (r.status === "fulfilled") {
      ev.set(asset, r.value);
      const durationMs = Math.max(0, r.value.observedAt - startedAt);
      checks.push({
        fingerprint: `checkpoint_capture:${asset}`,
        ok: true,
        category: "checkpoint_capture",
        severity: "low",
        asset,
        message: `Evidence captured for ${asset} in ${durationMs}ms`,
        evidence: {
          started_at: iso(startedAt),
          completed_at: iso(r.value.observedAt),
          duration_ms: durationMs,
          quote_count: r.value.quotes.length,
          failed_providers: r.value.failed,
        },
      });
    } else {
      const completedAt = Date.now();
      const reason = r.reason instanceof Error ? r.reason.message : String(r.reason);
      checks.push({
        fingerprint: `checkpoint_capture:${asset}`,
        ok: false,
        category: "checkpoint_capture",
        severity: "medium",
        asset,
        message: `Evidence capture failed for ${asset}: ${reason.slice(0, 500)}`,
        evidence: {
          started_at: iso(startedAt),
          completed_at: iso(completedAt),
          duration_ms: Math.max(0, completedAt - startedAt),
          error: reason.slice(0, 1000),
        },
        repair: "Retry automatically at the next checkpoint; inspect provider availability and capture latency",
      });
    }
  });

  const rows: Record<string, unknown>[] = [];
  const dq: Record<string, unknown>[] = [];
  for (const v of candidates) {
    const e = ev.get(v.asset);
    if (e) {
      // A stale response is still a real observation, not a second missing
      // provider. Keep the raw price/timestamps once, explicitly flag usability,
      // and never compute disagreement from a price excluded from the composite.
      const unavailable = new Set(e.failed);
      const received = new Set(e.quotes.map(q => q.source));
      const faults = recordedSpotFaults(e.quotes, e.observedAt);
      const providers: Record<string, unknown>[] = e.quotes.map(q => ({
        ...q, usable: !unavailable.has(q.source),
        devPct: !unavailable.has(q.source) && e.live.median ? ((q.price - e.live.median) / e.live.median) * 100 : null,
        ...(unavailable.has(q.source) ? {faults: faults.filter(fault => fault.venue === q.source)} : {}),
      }));
      for (const source of unavailable) if (!received.has(source)) providers.push({
        source, price: null, latencyMs: null, devPct: null, usable: false,
        ...(e.responseFailures?.[source] ? {responseFailure: e.responseFailures[source]} : {}),
        faults: faults.filter(fault => fault.venue === source),
      });
      if (e.barError) providers.push({ source: "kraken_ohlc", price: null, latencyMs: null, devPct: null, usable: false, error: e.barError, ...(e.barResponseFailure ? {responseFailure: e.barResponseFailure} : {}) });
      dq.push({ asset: v.asset, at: iso(e.observedAt), providers, disagreement_pct: e.disagreementPct, missing_candles_60: e.filled, score: e.score });
      for (const s of ["coinbase", "kraken", "bitstamp"]) {
        const ok = !unavailable.has(s) && received.has(s);
        const details = faults.filter(fault => fault.venue === s);
        const quote = e.quotes.find(q => q.source === s);
        const failure = e.responseFailures?.[s];
        const responseLabel = failure?.code === "HTTP_ERROR" ? `HTTP ${failure.status}`
          : failure?.code === "TIMEOUT" ? "request timed out"
          : failure?.code === "DEADLINE_EXHAUSTED" ? "checkpoint deadline exhausted before request"
          : failure?.code === "ABORTED" ? "request aborted"
          : failure?.code === "INVALID_PRICE" ? "response had no valid trade price"
          : null;
        checks.push({
          fingerprint: `provider:${s}:${v.asset}`, ok,
          category: "provider_drop", severity: "low", asset: v.asset,
          message: ok ? `${s}: fresh exchange trade for ${v.asset}`
            : responseLabel ? `${s}: ${responseLabel} for ${v.asset}`
            : details.length ? `${v.asset}: ${details.map(recordedFeedFaultLabel).join("; ")}`
            : `${s}: no usable exchange trade for ${v.asset}; cause unknown`,
          ...(ok ? {} : { repair: "Retried automatically at the next checkpoint" }),
          evidence: {
            at: iso(e.observedAt), quotes: e.quotes.length,
            event_at_ms: quote?.eventAt ?? null, received_at_ms: quote?.receivedAt ?? null,
            latency_ms: quote?.latencyMs ?? null, faults: details, response_failure: failure ?? null,
          },
        });
      }
      if (e.barError) {
        checks.push({ fingerprint: `provider:kraken_ohlc:${v.asset}`, ok: false, category: "provider_drop", severity: "low", asset: v.asset,
          message: `Kraken OHLC candles failed for ${v.asset}: ${e.barError}`, repair: "Retried automatically at the next checkpoint",
          evidence: { at: iso(e.observedAt), candleCount: e.live.bars.length, response_failure: e.barResponseFailure ?? null } });
      }
    }
    const capturedAt = e?.observedAt ?? Date.now();
    // Re-evaluate the five-second grace against when provider evidence actually finished.
    // The earlier worker timestamp is only a scheduling hint, never proof of capture time.
    // Only grade the marks frozen at invocation start, never marks that became due mid-fetch.
    for (const { minute, scheduledAt, missed } of (dueMinutesAtStart.get(v.ticker) ?? []).flatMap(mark => dueMarksForCapture(v.windowStart, [mark], now, capturedAt, graceOf(mark), !!e))) {
      const base = {
        ticker: v.ticker, asset: v.asset, kind: kindOf(minute), minute,
        window_start: iso(v.windowStart), window_end: iso(v.windowEnd), scheduled_at: iso(scheduledAt), captured_at: iso(capturedAt),
        yes_ask: v.yesAsk, no_ask: v.noAsk, reference: v.reference, rules_sha256: v.rulesSha256,
        // Every row in a bulk upsert must supply the NOT NULL validation flag.
        model_validated: false,
      };
      const g = guards[v.asset];
      const captureIssue = classifyCheckpointCapture(missed, !!e, !!g);
      if (captureIssue) {
        rows.push({ ...base, missed: captureIssue.missed, signal: "NO SIGNAL", gate: captureIssue.gate, model_version: g?.model?.version ?? "none", quality: "LOW",
          reason: captureIssue.missed && kindOf(minute) === "paper" ? "Paper check missed: no on-time capture in minute 11" : captureIssue.reason });
        continue;
      }
      // The classifier above has handled these cases; retain an explicit guard so
      // TypeScript can narrow the evidence and guard values for forecast evaluation.
      if (!e || !g) continue;
      if (!hasFreshMarketQuote(v.fetchedAt, capturedAt)) {
        rows.push({ ...base, missed: false, signal: "NO SIGNAL", gate: "feed", model_version: g.model?.version ?? "none", quality: "LOW",
          reason: "Kalshi market quote older than four seconds at evidence completion" });
        continue;
      }
      const f = forecast({ market: v, config: DEFAULT_CONFIG, live: e.live, guards: g, now: capturedAt });
      const enter = f.signal.startsWith("ENTER") && (!paperOnly || minute === PAPER_ENTRY_MINUTE);
      rows.push({
        ...base, missed: false, probability: f.pYes, edge: f.netEdge, signal: !enter && f.signal.startsWith("ENTER") ? "NO SIGNAL" : f.signal, reason: f.reason, gate: f.gate, quality: f.quality,
        direction: f.pUp == null ? null : f.pUp >= 0.5 ? "UP" : "DOWN",
        side: enter ? f.side : null,
        entry_price: enter ? (f.side === "YES" ? f.yesCost : f.noCost) : null,
        fees: enter ? (f.side === "YES" ? f.yesFee : f.noFee) : null,
        spot: e.live.median, p_up_calibrated: f.pUpCalibrated, p_up_baseline: f.pUpBaseline,
        model_id: f.modelId, model_version: f.modelVersion, model_validated: f.modelValidated === true,
        features: f.features ? { ...f.features, contrib: f.contrib } : null,
        regime_vol: f.regimeVol, regime_liq: f.regimeLiq, would_side: f.side, would_edge: f.netEdge,
        inputs: { sources: e.quotes, feedFaults: recordedSpotFaults(e.quotes, capturedAt), secondsLeft: f.secondsLeft, pUp: f.pUp, bars: e.live.bars.length, lastBarT: e.live.bars.at(-1)?.t ?? null, feeSource: f.feeSource, slippageAllowance: f.extraCost },
      });
    }
  }
  const minuteSignals = scheduledMinute === undefined ? undefined : buildMinuteSignals(views, ev, guards, scheduledMinute);
  if (!rows.length) return { written: 0, checks, quality: 0, minuteSignals };
  const { error } = await admin.from("records").upsert(rows as never, { onConflict: "ticker,minute,kind", ignoreDuplicates: true });
  if (error) throw new Error(`records insert: ${error.message}`);
  for (const r of rows) done.add(markKey(String(r["ticker"]), Number(r["minute"]), String(r["kind"])));
  if (dq.length) {
    const { error: qualityError } = await admin.from("data_quality").insert(dq as never);
    if (qualityError) {
      // The canonical checkpoint is already durable. Never erase or recapture it
      // just to repair diagnostics; report a failed stage rather than false success.
      throw new Error("Checkpoint stored; data-quality diagnostics write failed");
    }
  }
  return { written: rows.length, checks, quality: dq.length, minuteSignals };
}
