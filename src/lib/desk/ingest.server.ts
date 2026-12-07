// Ingests training data: Coinbase 1m candles and Kalshi settled 15-minute windows (incremental + bounded backfill).
import { ASSETS } from "./assets";
import { verifyRules } from "./forecast";
import { kalshiGet } from "../kalshi.server";
import { coinbaseRange } from "../spot.server";
import { rulesHash, num, type RawMarket } from "./markets.server";
import { runIngestionJobs } from "./ingestion-pool";
import { ingestionHealth, requestOutcome } from "./ingestion-health";
import { recoveryRange, hasFreshClosedCandle, selectHistoryAsset, closedMinuteEnd, MINUTE_MS, MAX_RANGE_MS } from "./history-recovery";
import type { Candle } from "./types";
import { logChecks, type Admin, type Check } from "./server/admin";
import { HISTORY_COOLDOWN_KEY, ProviderHttpError, cooldownDeadline, persistedCooldown, nextFailureStreak } from "./history-cooldown";

export const HISTORY_DAYS = 4.5;
const FRESHNESS_RANGE_MS = 3 * MINUTE_MS;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");


type Bounds = { candles: Record<string, { min: string; max: string; n: number }>; windows: Record<string, { min: string; max: string; n: number }> };

export async function runIngest(admin: Admin, now: number) {
  const { data, error } = await admin.rpc("ingest_bounds");
  if (error) throw new Error(`ingest_bounds: ${error.message}`);
  const b = (data ?? { candles: {}, windows: {} }) as unknown as Bounds;
  const horizon = now - HISTORY_DAYS * 86400_000;
  const end = closedMinuteEnd(now);
  const oldest = Math.ceil(horizon / MINUTE_MS) * MINUTE_MS;
  const assets = CRYPTO.map(a => ({ id: a.id, newest: Date.parse(b.candles[a.id]?.max ?? "") }));
  const chosen = selectHistoryAsset(assets, now);
  const jobs: { kind: "cb" | "kw"; asset: (typeof CRYPTO)[number]; start?: number; end?: number; path?: string }[] = [];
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
  const selected = CRYPTO.find(a => a.id === chosen?.id);
  let cooldown: { status: string; last_seen: string; evidence: unknown } | null = null;
  let deferCoinbase: string | undefined;
  if (selected) {
    const state = await admin.from("error_logs").select("status,last_seen,evidence").eq("fingerprint", HISTORY_COOLDOWN_KEY).maybeSingle();
    try {
      if (state.error) throw new Error("Cooldown state unavailable");
      cooldown = state.data;
      if (persistedCooldown(cooldown) > now) deferCoinbase = "Coinbase historical request deferred during persisted provider cooldown";
    } catch {
      deferCoinbase = "Coinbase historical request deferred: cooldown state unavailable";
    }
    const fresh = hasFreshClosedCandle(chosen?.newest, now);
    const scanStart = fresh ? oldest : Math.max(oldest, end - MAX_RANGE_MS);
    if (!deferCoinbase) {
      const stamps: number[] = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await admin.from("candles").select("t").eq("asset", selected.id).eq("source", "coinbase")
          .gte("t", new Date(scanStart).toISOString()).lt("t", new Date(end).toISOString())
          .order("t", {ascending:true}).range(offset, offset + 999);
        if (page.error || !page.data) throw new Error("Missing-range candle read unavailable");
        for (const row of page.data) {
          const t = Date.parse(row.t);
          if (!Number.isSafeInteger(t) || t % MINUTE_MS !== 0 || t < scanStart || t >= end || (stamps.length && t <= stamps[stamps.length - 1]!)) throw new Error("Invalid missing-range candle ordering");
          stamps.push(t);
        }
        if (page.data.length < 1000) break;
        if (offset >= Math.ceil((end - scanStart) / MINUTE_MS)) throw new Error("Missing-range scan exceeded bounded horizon");
      }
      const range = recoveryRange(stamps, scanStart, end, !fresh);
      // The recent freshness jobs above already cover this suffix. Keep the
      // bounded historical repair only when it starts before that suffix.
      if (range && range.start < freshnessStart) jobs.push({kind:"cb",asset:selected,...range});
    }
  }
  for (const a of CRYPTO) {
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
  const orderedJobs = jobs;
  const results = await runIngestionJobs(orderedJobs, async (j) => {
    if (j.kind === "cb") {
      const cs: Candle[] = (await coinbaseRange(j.asset.coinbase!, j.start!, j.end!))
        .filter(c => c.t % MINUTE_MS === 0 && c.t >= j.start! && c.t + MINUTE_MS <= j.end! && [c.o,c.h,c.l,c.c,c.v].every(Number.isFinite) && c.o > 0 && c.h > 0 && c.l > 0 && c.c > 0 && c.v >= 0 && c.l <= Math.min(c.o,c.c) && c.h >= Math.max(c.o,c.c));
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
    const failureStreak = nextFailureStreak(cooldown);
    const until = cooldownDeadline(throttled.reason.retryAfter, receivedAt, failureStreak, Math.random());
    await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: false, category: "provider_history_cooldown", severity: "low", message: "Coinbase historical endpoint returned HTTP 429", evidence: { until, receivedAt, failureStreak, retryAfter: throttled.reason.retryAfter, responseHeaders: throttled.reason.responseHeaders }, repair: "Wait for persisted cooldown before another historical request" }]);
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
  const successfulCandleJob = cbResults.find((result) => result.status === "fulfilled" && result.value > 0);
  if (!throttled && !deferCoinbase && !persisted.error && stored && successfulCandleJob?.status === "fulfilled") {
    await logChecks(admin, [{ fingerprint: HISTORY_COOLDOWN_KEY, ok: true, category: "provider_history_cooldown", severity: "low", message: "Coinbase request returned valid candles and persistence completed", evidence: { at: now, rows: successfulCandleJob.value } }]);
  }
  const health=ingestionHealth(CRYPTO.map(a=>a.id),outcomes,stored,Date.now());
  return { candles: candleRows.length, windows: windowRows.length, requests: jobs.length, checks, health };
}
