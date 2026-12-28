// Ingests training data: Coinbase 1m candles and Kalshi settled 15-minute windows (incremental + bounded backfill).
import { ASSETS } from "./assets";
import { verifyRules } from "./forecast";
import { kalshiGet } from "../kalshi.server";
import { coinbaseRange, krakenBars } from "../spot.server";
import { rulesHash, num, type RawMarket } from "./markets.server";
import { runIngestionJobs } from "./ingestion-pool";
import { ingestionHealth, requestOutcome } from "./ingestion-health";
import { largestMissingClosedRange, recoveryRange, hasFreshClosedCandle, selectHistoryAsset, closedMinuteEnd, MINUTE_MS, MAX_RANGE_MS, createEmptyHistoryRetry } from "./history-recovery";
import type { Candle } from "./types";
import { logChecks, type Admin, type Check } from "./server/admin";
import { HISTORY_COOLDOWN_KEY, ProviderHttpError, cooldownDeadline, persistedCooldown, nextFailureStreak } from "./history-cooldown";

export const HISTORY_DAYS = 4.5;
const FRESHNESS_RANGE_MS = 3 * MINUTE_MS;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");
const emptyHistoryRetry = createEmptyHistoryRetry();


type Bounds = { candles: Record<string, { min: string; max: string; n: number }>; windows: Record<string, { min: string; max: string; n: number }> };

export async function runIngest(admin: Admin, now: number, scope: "full" | "spot" = "full", retry = emptyHistoryRetry) {
  const { data, error } = await admin.rpc("ingest_bounds").abortSignal(AbortSignal.timeout(8000));
  if (error) throw new Error(`ingest_bounds: ${error.message}`);
  const b = (data ?? { candles: {}, windows: {} }) as unknown as Bounds;
  const horizon = now - HISTORY_DAYS * 86400_000;
  const end = closedMinuteEnd(now);
  const oldest = Math.ceil(horizon / MINUTE_MS) * MINUTE_MS;
  const assets = CRYPTO.map(a => ({ id: a.id, newest: Date.parse(b.candles[a.id]?.max ?? "") }));
  const chosen = selectHistoryAsset(assets, now);
  const jobs: { kind: "cb" | "kw" | "kr"; asset: (typeof CRYPTO)[number]; start?: number; end?: number; path?: string }[] = [];
  // Every crypto asset gets a bounded recent read on every worker run. The old
  // one-asset rotation left four of five assets stale by design. Historical
  // backfill remains limited to one selected asset below.
  const freshnessStart = Math.max(oldest, end - FRESHNESS_RANGE_MS);
  // Oldest stored candle first; rotate ties so repeated provider throttles cannot
  // always favor the first asset in the static list.
  const offset = Math.floor(now / MINUTE_MS) % CRYPTO.length;
  const recentOrder = [...CRYPTO.slice(offset), ...CRYPTO.slice(0, offset)].sort((a, b) => {
    const age = (id: string) => {
      const t = Date.parse(boundsFor(id)?.max ?? "");
      return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
    };
    return age(a.id) - age(b.id);
  });
  function boundsFor(id: string) { return b.candles[id]; }
  for (const asset of recentOrder) jobs.push({ kind: "cb", asset, start: freshnessStart, end });
  for (const asset of recentOrder) if (asset.krakenRest) jobs.push({ kind: "kr", asset });
  const selected = CRYPTO.find(a => a.id === chosen?.id);
  let cooldown: { status: string; last_seen: string; evidence: unknown } | null = null;
  let deferCoinbase: string | undefined;
  if (selected) {
    const state = await admin.from("error_logs").select("status,last_seen,evidence").eq("fingerprint", HISTORY_COOLDOWN_KEY).abortSignal(AbortSignal.timeout(8000)).maybeSingle();
    try {
      if (state.error) throw new Error("Cooldown state unavailable");
      cooldown = state.data;
      if (persistedCooldown(cooldown) > now) deferCoinbase = "Coinbase historical request deferred during persisted provider cooldown";
    } catch {
      deferCoinbase = "Coinbase historical request deferred: cooldown state unavailable";
    }
  }
  for (const a of scope === "full" ? CRYPTO : []) {
    const kw = b.windows[a.id];
    const wmax = kw ? Date.parse(kw.max) : null;
    const wmin = kw ? Date.parse(kw.min) : null;
    jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmax != null ? `&min_close_ts=${Math.floor(wmax / 1000)}` : ""}` });
    if (wmin == null || wmin > horizon + 15 * 60_000) {
      jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmin != null ? `&max_close_ts=${Math.floor(wmin / 1000) - 1}` : ""}` });
    }
  }
  let optionalHistoryDeferred: {asset:string;until:string}|undefined;
  let candlesPersisted = 0;
  const newestPersistedCoinbase = new Map<string, number>();
  let throttled = false;
  let cooldownWriteFailed = false;
  const windowRows: Record<string, unknown>[] = [];
  const checks: Check[] = [];
  const orderedJobs = jobs;
  const execute = async (j: (typeof jobs)[number]) => {
    if (j.kind === "kr") {
      const { bars } = await krakenBars(j.asset, now);
      const rows = bars.filter(c => c.t >= Math.max(oldest, end - 720 * MINUTE_MS) && c.t + MINUTE_MS <= end).map(c => ({ asset: j.asset.id, source: "kraken", t: new Date(c.t).toISOString(), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v }));
      if (rows.length) {
        const { error } = await admin.from("candles").upsert(rows as never, { onConflict: "asset,source,t", ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(8000));
        if (error) throw new Error("Kraken candle persistence unavailable");
        candlesPersisted += rows.length;
      }
      return rows.length;
    }
    if (j.kind === "cb") {
      let cs: Candle[];
      try {
        cs = (await coinbaseRange(j.asset.coinbase!, j.start!, j.end!))
          .filter(c => c.t % MINUTE_MS === 0 && c.t >= j.start! && c.t + MINUTE_MS <= j.end! && [c.o,c.h,c.l,c.c,c.v].every(Number.isFinite) && c.o > 0 && c.h > 0 && c.l > 0 && c.c > 0 && c.v >= 0 && c.l <= Math.min(c.o,c.c) && c.h >= Math.max(c.o,c.c));
      } catch (error) {
        // Persist a real rate limit immediately, before any unrelated provider work.
        if (error instanceof ProviderHttpError && error.host === "api.exchange.coinbase.com" && error.status === 429) {
          throttled = true;
          const receivedAt = Date.now();
          const failureStreak = nextFailureStreak(cooldown);
          const until = cooldownDeadline(error.retryAfter, receivedAt, failureStreak, Math.random());
          try {
            await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: false, category: "provider_history_cooldown", severity: "low", message: "Coinbase historical endpoint returned HTTP 429", evidence: { until, receivedAt, failureStreak, retryAfter: error.retryAfter, responseHeaders: error.responseHeaders }, repair: "Wait for persisted cooldown before another historical request" }], AbortSignal.timeout(8000));
          } catch { cooldownWriteFailed = true; }
        }
        // Preserve the original 429 so the serialized lane stops even if logging failed.
        throw error;
      }
      if (cs.length) {
        const rows = cs.map(c => ({ asset: j.asset.id, source: "coinbase", t: new Date(c.t).toISOString(), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v }));
        const { error } = await admin.from("candles").upsert(rows as never, { onConflict: "asset,source,t", ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(8000));
        if (error) throw new Error("Coinbase candle persistence unavailable");
        // Commit each asset independently, before any slow Kalshi requests finish.
        candlesPersisted += cs.length;
        const newest = Math.max(...cs.map(c => c.t));
        newestPersistedCoinbase.set(j.asset.id, Math.max(newest, newestPersistedCoinbase.get(j.asset.id) ?? -Infinity));
      }
      return cs.length;
    }
    const r = await kalshiGet<{ markets: RawMarket[] }>(j.path!);
    for (const m of r.body.markets) {
      if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no")) continue;
      const v = verifyRules(m, j.asset.series);
      windowRows.push({ ticker: m.ticker, asset: j.asset.id, series: j.asset.series, open_time: m.open_time, close_time: m.close_time, strike: num(m.floor_strike), result: m.result, expiration_value: num(m.expiration_value), yes_direction: v.yesDirection, rules_sha256: await rulesHash(m) });
    }
    return r.body.markets.length;
  };
  const results = await runIngestionJobs(orderedJobs, execute, deferCoinbase);
  // Optional historical repair must not delay recent writes. Keep the old
  // one-asset range bound, and defer it on a failed/slow recent round.
  if (selected && !deferCoinbase && !throttled && Date.now() - now < 30_000 &&
      results.every((r, i) => orderedJobs[i]!.kind !== "cb" || r.status === "fulfilled")) {
    // The pre-ingestion bounds are commonly two minutes old on the next
    // cron tick. Freshness for the *optional history selection* must account
    // for successful recent writes; the final health gate still re-reads DB.
    const fresh = hasFreshClosedCandle(newestPersistedCoinbase.get(selected.id), now) ||
      hasFreshClosedCandle(chosen?.newest, now);
    const scanStart = fresh ? oldest : Math.max(oldest, end - MAX_RANGE_MS);
    let range: ReturnType<typeof recoveryRange> = null;
    try {
      const stamps: number[] = [];
      const signal = AbortSignal.timeout(5000);
      for (let offset = 0; ; offset += 1000) {
        const page = await admin.from("candles").select("t").eq("asset", selected.id).eq("source", "coinbase")
          .gte("t", new Date(scanStart).toISOString()).lt("t", new Date(end).toISOString())
          .order("t", {ascending:true}).range(offset, offset + 999).abortSignal(signal);
        if (page.error || !page.data) throw new Error("Missing-range candle read unavailable");
        for (const row of page.data) {
          const t = Date.parse(row.t);
          if (!Number.isSafeInteger(t) || t % MINUTE_MS !== 0 || t < scanStart || t >= end || (stamps.length && t <= stamps[stamps.length - 1]!)) throw new Error("Invalid missing-range candle ordering");
          stamps.push(t);
        }
        if (page.data.length < 1000) break;
        if (offset >= Math.ceil((end - scanStart) / MINUTE_MS)) throw new Error("Missing-range scan exceeded bounded horizon");
      }
      range = fresh ? largestMissingClosedRange(stamps, scanStart, end, now) : recoveryRange(stamps, scanStart, end, true);
      checks.push({fingerprint:"ingest:coinbase_history:scan",ok:true,category:"ingest",severity:"low",message:"Bounded historical range scan completed",evidence:{at:new Date(now).toISOString()}});
    } catch {
      checks.push({fingerprint:"ingest:coinbase_history:scan",ok:false,category:"ingest",severity:"low",message:"Bounded historical range scan unavailable",repair:"Retry after recent candles are persisted",evidence:{at:new Date(now).toISOString()}});
    }
    if (range && range.start < freshnessStart && Date.now() - now < 30_000) {
      const until = retry.deferUntil(selected.id, range, fresh, Date.now());
      if (until !== null) {
        optionalHistoryDeferred = {asset:selected.id,until:new Date(until).toISOString()};
      } else {
        const job = {kind:"cb" as const,asset:selected,...range};
        orderedJobs.push(job);
        const historyResults = await runIngestionJobs([job], execute);
        results.push(...historyResults);
        const response = historyResults[0];
        if (response?.status === "fulfilled") retry.record(selected.id,range,fresh,response.value,Date.now());
      }
    }
  }
  if (cooldownWriteFailed) throw new Error("Coinbase HTTP 429 cooldown persistence unavailable");
  const cbResults = results.filter((_, i) => orderedJobs[i]!.kind === "cb");
  const outcomes=results.map((r,i)=>requestOutcome({kind:orderedJobs[i]!.kind,asset:orderedJobs[i]!.asset.id},r,deferCoinbase));
  // A deferred request is not a success and must not resolve an earlier provider error.
  for (const outcome of outcomes) {
    if(outcome.status==="deferred")continue;
    const src=outcome.provider==="coinbase"?"coinbase_candles":outcome.provider==="kraken"?"kraken_candles":"kalshi_settled";
    checks.push({fingerprint:`ingest:${src}:${outcome.asset}`,ok:outcome.status==="succeeded",category:"ingest",severity:"low",asset:outcome.asset,
      message:outcome.status==="succeeded"?`${src} request completed`:`${src} request failed${outcome.httpStatus?": HTTP "+outcome.httpStatus:""}`,
      repair:"Retry on scheduled worker subject to provider cooldown",evidence:{at:new Date(now).toISOString(),status:outcome.status,rows:outcome.rows,httpStatus:outcome.httpStatus??null}});
  }
  if (windowRows.length) {
    const { error: e } = await admin.from("kalshi_windows").upsert(windowRows as never, { onConflict: "ticker", ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(8000));
    if (e) throw new Error(`windows upsert: ${e.message}`);
  }
  // The provider response is not proof of persistence or freshness. Re-read
  // Coinbase-only stored bounds after the writes; unavailable evidence fails closed.
  const persisted=await admin.rpc("ingest_bounds").abortSignal(AbortSignal.timeout(8000));
  const stored=persisted.error?null:(persisted.data as unknown as Partial<Bounds>|null)?.candles??null;
  const successfulCandleJob = cbResults.find((result) => result.status === "fulfilled" && result.value > 0);
  if (!throttled && !deferCoinbase && !persisted.error && stored && successfulCandleJob?.status === "fulfilled") {
    await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: true, category: "provider_history_cooldown", severity: "low", message: "Coinbase request returned valid candles and persistence completed", evidence: { at: now, rows: successfulCandleJob.value } }], AbortSignal.timeout(8000));
  }
  const health={...ingestionHealth(CRYPTO.map(a=>a.id),outcomes,stored,Date.now()),...(optionalHistoryDeferred ? {optionalHistoryDeferred} : {})};
  return { candles: candlesPersisted, windows: windowRows.length, requests: jobs.length, checks, health };
}
