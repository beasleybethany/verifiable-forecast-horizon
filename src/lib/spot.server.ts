// Server-side REST market evidence: exchange spot quotes, Kraken 1m bars (live features), Coinbase history (training).
import type { AssetConfig } from "./desk/assets";
import type { Candle } from "./desk/types";
import { fillGaps, type Bar } from "./desk/features";
import { closedCandles, hasFreshLookback, validCandle } from "./desk/candle-integrity";
import { hasAgreedPrices } from "./desk/feed-health";
import type { LiveInput } from "./desk/forecast";

import { ProviderHttpError, rateLimitHeaders } from "./desk/history-cooldown";

const T = 6000;
// Canonical checkpoints have an absolute deadline, shared across queued assets.
// Historical ingestion and other consumers retain their existing request budget.
export const CHECKPOINT_VENUE_TIMEOUT_MS = 2200;
class CheckpointDeadlineError extends Error {}

async function j(url: string, deadlineAt?: number): Promise<unknown> {
  const timeout = deadlineAt === undefined ? T : Math.min(CHECKPOINT_VENUE_TIMEOUT_MS, Math.floor(deadlineAt - Date.now()));
  if (!Number.isFinite(timeout) || timeout <= 0) throw new CheckpointDeadlineError("Checkpoint deadline exhausted before request");
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "kalshi-edge-desk" }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new ProviderHttpError(new URL(url).host, r.status, r.status === 429 ? r.headers.get("Retry-After") : null, r.status === 429 ? rateLimitHeaders(r.headers) : {});
  return r.json();
}

const cbRow = (r: number[]): Candle => ({ t: r[0]! * 1000, l: r[1]!, h: r[2]!, o: r[3]!, c: r[4]!, v: r[5]! });

export async function coinbaseCandles(product: string, limit = 90): Promise<Candle[]> {
  const raw = (await j(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=60`)) as number[][];
  return closedCandles(raw.filter((r) => r.length >= 6 && r.every(Number.isFinite)).map(cbRow), Date.now()).slice(-limit);
}

/** Up to 300 one-minute Coinbase candles in [startMs, endMs). */
export async function coinbaseRange(product: string, startMs: number, endMs: number): Promise<Candle[]> {
  const q = `granularity=60&start=${new Date(startMs).toISOString()}&end=${new Date(endMs).toISOString()}`;
  const raw = (await j(`https://api.exchange.coinbase.com/products/${product}/candles?${q}`)) as number[][];
  return closedCandles(raw.filter((r) => r.length >= 6 && r.every(Number.isFinite)).map(cbRow), Math.min(endMs, Date.now())).filter((c) => c.t >= startMs);
}

/** Kraken 1m OHLC (fresh, ~720 bars). Returns closed bars (gap-filled) and the in-progress bar. */
export async function krakenBars(asset: AssetConfig, now: number, deadlineAt?: number): Promise<{ bars: Bar[]; current: Bar | null; filled: number }> {
  if (!asset.krakenRest) return { bars: [], current: null, filled: 0 };
  const d = (await j(`https://api.kraken.com/0/public/OHLC?pair=${asset.krakenRest}&interval=1`, deadlineAt)) as { error?: string[]; result?: Record<string, unknown> };
  if (d.error?.length) throw new Error(`kraken ${d.error.join(",")}`);
  const key = Object.keys(d.result ?? {}).find((k) => k !== "last");
  const rows = (key ? (d.result![key] as (string | number)[][]) : []).map((r) => ({ t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[6]) }));
  const bars = closedCandles(rows, now);
  const current = rows.find((b) => validCandle(b) && b.t === Math.floor(now / 60_000) * 60_000) ?? null;
  // Count short gaps for diagnostics, but do not present synthetic flat candles to the model.
  const { filled } = fillGaps(bars);
  return { bars, current, filled };
}

export async function krakenBarsResult(asset: AssetConfig, now: number, deadlineAt?: number): Promise<{ value: { bars: Bar[]; current: Bar | null; filled: number }; error: string | null; failure?: SpotResponseFailure }> {
  try {
    return { value: await krakenBars(asset, now, deadlineAt), error: null };
  } catch (error) {
    return { value: { bars: [], current: null, filled: 0 }, error: error instanceof Error ? error.message : String(error), failure: responseFailure(error) };
  }
}

export interface SpotQuote { source: string; price: number; latencyMs: number; eventAt?: number; receivedAt?: number }
type TimedPrice = { price: number; eventAt: number };
export function latestKrakenTrade(raw: unknown): TimedPrice {
  const d=raw as {error?:string[];result?:Record<string,unknown>};
  if(d.error?.length) throw new Error("Kraken trades unavailable");
  const pairs=Object.entries(d.result??{}).filter(([key])=>key!=="last");
  if(pairs.length!==1||!Array.isArray(pairs[0]![1])) throw new Error("Kraken trade pair unavailable");
  const rows=pairs[0]![1] as (string|number)[][];
  return rows.map(r=>({price:Number(r[0]),eventAt:Number(r[2])*1000})).filter(v=>Number.isFinite(v.eventAt)&&Number.isFinite(v.price)&&v.price>0)
    .sort((a,b)=>b.eventAt-a.eventAt)[0]??{price:NaN,eventAt:NaN};
}
function latestBitstampTrade(raw: unknown): TimedPrice {
  if(!Array.isArray(raw)) throw new Error("Bitstamp trades unavailable");
  return (raw as {date:string;price:string}[]).map(r=>({price:Number(r.price),eventAt:Number(r.date)*1000}))
    .filter(v=>Number.isFinite(v.eventAt)&&Number.isFinite(v.price)&&v.price>0).sort((a,b)=>b.eventAt-a.eventAt)[0]??{price:NaN,eventAt:NaN};
}

export type SpotResponseFailure =
  | { code: "HTTP_ERROR"; status: number }
  | { code: "TIMEOUT" | "DEADLINE_EXHAUSTED" | "ABORTED" | "INVALID_PRICE" | "RESPONSE_UNAVAILABLE" };

function responseFailure(reason: unknown): SpotResponseFailure {
  if (reason instanceof CheckpointDeadlineError) return { code: "DEADLINE_EXHAUSTED" };
  if (reason instanceof ProviderHttpError) return { code: "HTTP_ERROR", status: reason.status };
  if (reason instanceof Error || reason instanceof DOMException) {
    if (reason.name === "TimeoutError") return { code: "TIMEOUT" };
    if (reason.name === "AbortError") return { code: "ABORTED" };
  }
  return { code: "RESPONSE_UNAVAILABLE" };
}

export async function restSpot(asset: AssetConfig, deadlineAt?: number): Promise<{ quotes: SpotQuote[]; failed: string[]; responseFailures: Record<string, SpotResponseFailure> }> {
  const timed = async (source: string, url: string, pick: (d: unknown) => TimedPrice): Promise<SpotQuote> => {
    const t0 = Date.now();
    const d = await j(url, deadlineAt);
    const receivedAt=Date.now();
    return { source, ...pick(d), receivedAt, latencyMs: receivedAt - t0 };
  };
  const jobs: { source: string; p: Promise<SpotQuote> }[] = [];
  if (asset.coinbase) jobs.push({ source: "coinbase", p: timed("coinbase", `https://api.exchange.coinbase.com/products/${asset.coinbase}/ticker`, (d) => { const t=d as {price:string;time:string}; return {price:Number(t.price),eventAt:Date.parse(t.time)}; }) });
  if (asset.krakenRest) jobs.push({ source: "kraken", p: timed("kraken", `https://api.kraken.com/0/public/Trades?pair=${asset.krakenRest}&count=10`, latestKrakenTrade) });
  if (asset.bitstamp) jobs.push({ source: "bitstamp", p: timed("bitstamp", `https://www.bitstamp.net/api/v2/transactions/${asset.bitstamp}/?time=minute`, latestBitstampTrade) });
  const settled = await Promise.allSettled(jobs.map((x) => x.p));
  const quotes: SpotQuote[] = [];
  const failed: string[] = [];
  const responseFailures: Record<string, SpotResponseFailure> = {};
  settled.forEach((s, i) => {
    const source = jobs[i]!.source;
    if (s.status === "fulfilled" && Number.isFinite(s.value.price) && s.value.price > 0) quotes.push(s.value);
    else {
      failed.push(source);
      if (s.status === "fulfilled") responseFailures[source] = { code: "INVALID_PRICE" };
      else responseFailures[source] = responseFailure(s.reason);
    }
  });
  return { quotes, failed, responseFailures };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export interface Evidence { live: LiveInput; quotes: SpotQuote[]; failed: string[]; filled: number; disagreementPct: number | null; score: number; observedAt: number; barError: string | null; responseFailures?: Record<string, SpotResponseFailure>; barResponseFailure?: SpotResponseFailure }

/** A network response time is not a trade timestamp. Both must be verified. */
export function quoteAgeMs(quote: SpotQuote, observedAt: number): number {
  const { eventAt, receivedAt, latencyMs } = quote;
  if (eventAt == null || receivedAt == null || ![eventAt, receivedAt, latencyMs, observedAt].every(Number.isFinite) ||
      latencyMs < 0 || latencyMs > 4000 || eventAt > receivedAt || receivedAt > observedAt) return Infinity;
  return observedAt - eventAt;
}
export function spotFeedList(
  asset: Pick<AssetConfig, "coinbase" | "krakenRest" | "bitstamp">,
  quotes: SpotQuote[],
  observedAt = Date.now(),
): NonNullable<LiveInput["feedList"]> {
  const expected = [
    asset.coinbase ? "coinbase" : null,
    asset.krakenRest ? "kraken" : null,
    asset.bitstamp ? "bitstamp" : null,
  ].filter((source): source is string => source != null);
  return expected.map((name) => {
    const quote = quotes.find((item) => item.source === name);
    return {
      name,
      ageSec: quote ? quoteAgeMs(quote, observedAt) / 1000 : Number.POSITIVE_INFINITY,
      critical: name === "coinbase" || name === "kraken",
    };
  });
}

/** Server-side evidence for one crypto asset at a checkpoint: 3-exchange composite + Kraken closed bars. */
export async function serverEvidence(asset: AssetConfig, now: number, deadlineAt?: number): Promise<Evidence> {
  const [spot, barsResult] = await Promise.all([restSpot(asset, deadlineAt), krakenBarsResult(asset, now, deadlineAt)]);
  const kb = barsResult.value;
  const observedAt = Date.now();
  const freshQuotes = spot.quotes.filter(q => quoteAgeMs(q, observedAt) <= 4000);
  const vals = freshQuotes.map(q=>q.price);
  const med = median(vals);
  const disagreementPct = med && vals.length > 1 ? ((Math.max(...vals) - Math.min(...vals)) / med) * 100 : null;
  // Diagnostics must agree with the same event-age checks that build the
  // composite. A successful HTTP response can still be an unusable old trade.
  const failed = [...new Set([...spot.failed, ...spot.quotes.filter(q => quoteAgeMs(q, observedAt) > 4000).map(q=>q.source)])];
  const freshBars = hasFreshLookback(kb.bars, observedAt);
  const score = vals.length === 0 ? 0 : Math.max(0, Math.min(100, 100 - failed.length * 25 - (barsResult.error ? 40 : 0) - Math.min(30, kb.filled * 3) - Math.min(30, (disagreementPct ?? 0) * 100) - (!freshBars ? 40 : 0)));
  return {
    observedAt, // Actual completion time of the exchange evidence requests, not the scheduled mark time.
    live: { healthy: vals.length >= 2 && med != null && hasAgreedPrices(disagreementPct) && freshBars, median: med, feedsLive: vals.length, spreadPct: disagreementPct, feedList: spotFeedList(asset, spot.quotes, observedAt), bars: freshBars ? kb.bars : [] },
    quotes: spot.quotes,
    failed,
    filled: kb.filled,
    disagreementPct,
    score,
    barError: barsResult.error,
    responseFailures: spot.responseFailures,
    ...(barsResult.failure ? {barResponseFailure: barsResult.failure} : {}),
  };
}
