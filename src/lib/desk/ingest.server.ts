// Ingests training data: Coinbase 1m candles and Kalshi settled 15-minute windows (incremental + bounded backfill).
import { ASSETS } from "./assets";
import { verifyRules } from "./forecast";
import { kalshiGet } from "../kalshi.server";
import { coinbaseRange } from "../spot.server";
import { rulesHash, num, type RawMarket } from "./markets.server";
import { runIngestionJobs } from "./ingestion-pool";
import { ingestionHealth, requestOutcome } from "./ingestion-health";
import { orderHistoryJobs, shouldQueueBackfill, type HistoryLane } from "./history-order";
import type { Candle } from "./types";
import { logChecks, type Admin, type Check } from "./server/admin";
import { HISTORY_COOLDOWN_KEY, ProviderHttpError, cooldownDeadline, persistedCooldown } from "./history-cooldown";

export const HISTORY_DAYS = 4.5;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");
const CHUNK = 300 * 60_000;

type Bounds = { candles: Record<string, { min: string; max: string; n: number }>; windows: Record<string, { min: string; max: string; n: number }> };

export async function runIngest(admin: Admin, now: number) {
  const { data, error } = await admin.rpc("ingest_bounds");
  if (error) throw new Error(`ingest_bounds: ${error.message}`);
  const b = (data ?? { candles: {}, windows: {} }) as unknown as Bounds;
  const horizon = now - HISTORY_DAYS * 86400_000;
  // Freshness first: while any asset's recent candles are behind, the backfill lane is
  // held so it cannot compete with keeping the live candle stream current.
  const recentBehind = CRYPTO.some((a) => {
    const row = b.candles[a.id];
    const max = row ? Date.parse(row.max) : null;
    return max == null || now - max > 2 * 60_000;
  });
  const queueBackfill = shouldQueueBackfill(recentBehind);
  const jobs: { kind: "cb" | "kw"; asset: (typeof CRYPTO)[number]; start?: number; end?: number; path?: string; historyLane?: HistoryLane }[] = [];
  for (const a of CRYPTO) {
    const cb = b.candles[a.id];
    const max = cb ? Date.parse(cb.max) : null;
    const min = cb ? Date.parse(cb.min) : null;
    if (max == null || now - max > 2 * 60_000) jobs.push({ kind: "cb", asset: a, historyLane: "recent", start: Math.max(max != null ? max + 60_000 : now - CHUNK, now - CHUNK), end: now });
    if (queueBackfill && (min == null || min > horizon + 60_000)) {
      const end = min ?? now - CHUNK;
      jobs.push({ kind: "cb", asset: a, historyLane: "backfill", start: end - CHUNK, end });
    }
    const kw = b.windows[a.id];
    const wmax = kw ? Date.parse(kw.max) : null;
    const wmin = kw ? Date.parse(kw.min) : null;
    jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmax != null ? `&min_close_ts=${Math.floor(wmax / 1000)}` : ""}` });
    if (wmin == null || wmin > horizon + 15 * 60_000) {
      jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmin != null ? `&max_close_ts=${Math.floor(wmin / 1000) - 1}` : ""}` });
    }
  }
  const candleRows: Record<string, unknown>[] = [];
  const windowRows: Record<string, unknown>[] = [];
  const checks: Check[] = [];
  const orderedJobs = orderHistoryJobs(jobs, CRYPTO.map(a => a.id), now);
  let deferCoinbase: string | undefined;
  if (orderedJobs.some(j => j.kind === "cb")) {
    const { data, error } = await admin.from("error_logs").select("status,last_seen,evidence").eq("fingerprint", HISTORY_COOLDOWN_KEY).maybeSingle();
    try {
      if (error) throw new Error("Cooldown state unavailable");
      if (persistedCooldown(data) > now) deferCoinbase = "Coinbase historical request deferred during persisted provider cooldown";
    } catch {
      deferCoinbase = "Coinbase historical request deferred: cooldown state unavailable";
    }
  }
  const results = await runIngestionJobs(orderedJobs, async (j) => {
    if (j.kind === "cb") {
      const cs: Candle[] = await coinbaseRange(j.asset.coinbase!, j.start!, j.end!);
      for (const c of cs) candleRows.push({ asset: j.asset.id, source: "coinbase", t: new Date(c.t).toISOString(), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
      return cs.length;
    }
    const r = await kalshiGet<{ markets: RawMarket[] }>(j.path!);
    for (const m of r.body.markets) {
      if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no")) continue;
      const v = verifyRules(m, j.asset.series);
      windowRows.push({ ticker: m.ticker, asset: j.asset.id, series: j.asset.series, open_time: m.open_time, close_time: m.close_time, strike: num(m.floor_strike), result: m.result, expiration_value: num(m.expiration_value), yes_direction: v.yesDirection, rules_sha256: await rulesHash(m) });
    }
    return r.body.markets.length;
  }, deferCoinbase);
  // Record only an actual upstream 429, never renew the deadline on a deferred job.
  const cbResults = results.filter((_, i) => orderedJobs[i]!.kind === "cb");
  const throttled = cbResults.find(r => r.status === "rejected" && r.reason instanceof ProviderHttpError && r.reason.host === "api.exchange.coinbase.com" && r.reason.status === 429);
  if (throttled?.status === "rejected") {
    const receivedAt = Date.now();
    const until = cooldownDeadline(throttled.reason.retryAfter, receivedAt);
    await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: false, category: "provider_history_cooldown", severity: "low", message: "Coinbase historical endpoint returned HTTP 429", evidence: { until, receivedAt }, repair: "Wait for persisted cooldown before another historical request" }]);
  } else if (!deferCoinbase && cbResults.length && cbResults.every(r => r.status === "fulfilled")) {
    await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: true, category: "provider_history_cooldown", severity: "low", message: "Coinbase historical requests succeeded", evidence: { at: now } }]);
  }
  const outcomes=results.map((r,i)=>requestOutcome({kind:orderedJobs[i]!.kind,asset:orderedJobs[i]!.asset.id},r,deferCoinbase));
  // A deferred request is not a success and must not resolve an earlier provider error.
  for (const outcome of outcomes) {
    if(outcome.status==="deferred")continue;
    const src=outcome.provider==="coinbase"?"coinbase_candles":"kalshi_settled";
    checks.push({fingerprint:`ingest:${src}:${outcome.asset}`,ok:outcome.status==="succeeded",category:"ingest",severity:"low",asset:outcome.asset,
      message:outcome.status==="succeeded"?`${src} request completed`:`${src} request failed${outcome.httpStatus?": HTTP "+outcome.httpStatus:""}`,
      repair:"Retry on scheduled worker subject to provider cooldown",evidence:{at:new Date(now).toISOString(),status:outcome.status,rows:outcome.rows,httpStatus:outcome.httpStatus??null}});
  }
  for (let i = 0; i < candleRows.length; i += 1000) {
    const { error: e } = await admin.from("candles").upsert(candleRows.slice(i, i + 1000) as never, { onConflict: "asset,source,t", ignoreDuplicates: true });
    if (e) throw new Error(`candles upsert: ${e.message}`);
  }
  if (windowRows.length) {
    const { error: e } = await admin.from("kalshi_windows").upsert(windowRows as never, { onConflict: "ticker", ignoreDuplicates: true });
    if (e) throw new Error(`windows upsert: ${e.message}`);
  }
  // The provider response is not proof of persistence or freshness. Re-read
  // Coinbase-only stored bounds after the writes; unavailable evidence fails closed.
  const persisted=await admin.rpc("ingest_bounds");
  const stored=persisted.error?null:(persisted.data as unknown as Partial<Bounds>|null)?.candles??null;
  const health=ingestionHealth(CRYPTO.map(a=>a.id),outcomes,stored,Date.now());
  return { candles: candleRows.length, windows: windowRows.length, requests: jobs.length, checks, health };
}
