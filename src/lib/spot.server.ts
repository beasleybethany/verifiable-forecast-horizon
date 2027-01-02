// Server-side REST market evidence: exchange spot quotes, Kraken 1m bars (live features), Coinbase history (training).
import type { AssetConfig } from "./desk/assets";
import type { Candle } from "./desk/types";
import { fillGaps, type Bar } from "./desk/features";
import { closedCandles, hasFreshLookback, validCandle } from "./desk/candle-integrity";
import { hasAgreedPrices } from "./desk/feed-health";
import type { LiveInput } from "./desk/forecast";

import { ProviderHttpError, rateLimitHeaders } from "./desk/history-cooldown";

const T = 6000;

async function j(url: string, onResponse?: (status: number) => void): Promise<unknown> {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "kalshi-edge-desk" }, signal: AbortSignal.timeout(T) });
  onResponse?.(r.status);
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
export async function krakenBars(asset: AssetConfig, now: number): Promise<{ bars: Bar[]; current: Bar | null; filled: number }> {
  if (!asset.krakenRest) return { bars: [], current: null, filled: 0 };
  const d = (await j(`https://api.kraken.com/0/public/OHLC?pair=${asset.krakenRest}&interval=1`)) as { error?: string[]; result?: Record<string, unknown> };
  if (d.error?.length) throw new Error(`kraken ${d.error.join(",")}`);
  const key = Object.keys(d.result ?? {}).find((k) => k !== "last");
  const rows = (key ? (d.result![key] as (string | number)[][]) : []).map((r) => ({ t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[6]) }));
  const bars = closedCandles(rows, now);
  const current = rows.find((b) => validCandle(b) && b.t === Math.floor(now / 60_000) * 60_000) ?? null;
  // Count short gaps for diagnostics, but do not present synthetic flat candles to the model.
  const { filled } = fillGaps(bars);
  return { bars, current, filled };
}

export async function krakenBarsResult(asset: AssetConfig, now: number): Promise<{ value: { bars: Bar[]; current: Bar | null; filled: number }; error: string | null }> {
  try {
    return { value: await krakenBars(asset, now), error: null };
  } catch (error) {
    return { value: { bars: [], current: null, filled: 0 }, error: error instanceof Error ? error.message : String(error) };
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

// Never persist arbitrary JSON key strings or values. Only recognized trade
// fields may appear in diagnostic shape summaries; unexpected keys are counted.
const SAFE_TRADE_KEYS = ["price", "time", "date", "amount", "tid", "type", "trade_id", "size", "side",
  "bid", "ask", "volume", "error", "result", "last", "code", "status", "message"] as const;
type JsonKind = "array" | "object" | "null" | "string" | "number" | "boolean" | "unknown";
type KeyShape = { knownKeys: string[]; otherKeyCount: number };
export type SpotPayloadShape = KeyShape & {
  kind: JsonKind;
  itemCount?: number;
  itemCountCapped?: boolean;
  firstItemKind?: JsonKind;
  firstItemKeys?: KeyShape;
};
function jsonKind(raw: unknown): JsonKind {
  if (raw === null) return "null";
  if (Array.isArray(raw)) return "array";
  switch (typeof raw) {
    case "object": return "object";
    case "string": return "string";
    case "number": return "number";
    case "boolean": return "boolean";
    default: return "unknown";
  }
}
function keyShape(raw: unknown): KeyShape {
  if (jsonKind(raw) !== "object") return { knownKeys: [], otherKeyCount: 0 };
  const row = raw as Record<string, unknown>;
  const knownKeys = SAFE_TRADE_KEYS.filter(key => Object.hasOwn(row, key));
  return { knownKeys: [...knownKeys], otherKeyCount: Math.min(1000, Object.keys(row).length - knownKeys.length) };
}
export function describeSpotPayload(raw: unknown): SpotPayloadShape {
  const kind = jsonKind(raw);
  return {
    kind, ...keyShape(raw),
    ...(Array.isArray(raw) ? {
      itemCount: Math.min(1000, raw.length),
      ...(raw.length > 1000 ? { itemCountCapped: true } : {}),
      ...(raw.length ? { firstItemKind: jsonKind(raw[0]), ...(jsonKind(raw[0]) === "object" ? { firstItemKeys: keyShape(raw[0]) } : {}) } : {}),
    } : {}),
  };
}
type SpotFailureMetadata = { latencyMs?: number; status?: number; payloadShape?: SpotPayloadShape };
export type SpotResponseFailure = SpotFailureMetadata & (
  | { code: "HTTP_ERROR"; status: number }
  | { code: "TIMEOUT" | "ABORTED" | "INVALID_PRICE" | "NO_RECENT_TRADES" | "RESPONSE_UNAVAILABLE" }
);

export async function restSpot(asset: AssetConfig): Promise<{ quotes: SpotQuote[]; failed: string[]; responseFailures: Record<string, SpotResponseFailure> }> {
  type Observation = { quote: SpotQuote } | { failure: SpotResponseFailure };
  const timed = async (source: string, url: string, pick: (d: unknown) => TimedPrice): Promise<Observation> => {
    const t0 = Date.now();
    let status: number | undefined;
    let d: unknown;
    let receivedAt: number | undefined;
    const metadata = (): SpotFailureMetadata => ({
      latencyMs: Math.max(0, (receivedAt ?? Date.now()) - t0),
      ...(status !== undefined ? { status } : {}),
      ...(receivedAt !== undefined ? { payloadShape: describeSpotPayload(d) } : {}),
    });
    try {
      d = await j(url, value => { if (Number.isInteger(value) && value >= 100 && value <= 599) status = value; });
      receivedAt = Date.now();
      // Bitstamp's minute transaction endpoint may return a successful empty
      // list when nothing traded. That is absent evidence, not a malformed price.
      if (source === "bitstamp" && status === 200 && Array.isArray(d) && d.length === 0) {
        return { failure: { code: "NO_RECENT_TRADES", ...metadata() } };
      }
      const quote = { source, ...pick(d), receivedAt, latencyMs: receivedAt - t0 };
      return Number.isFinite(quote.price) && quote.price > 0 ? { quote }
        : { failure: { code: "INVALID_PRICE", ...metadata() } };
    } catch (error) {
      const detail = metadata();
      if (error instanceof ProviderHttpError) return { failure: { ...detail, code: "HTTP_ERROR", status: error.status } };
      if ((error instanceof Error || error instanceof DOMException) && error.name === "TimeoutError") return { failure: { ...detail, code: "TIMEOUT" } };
      if ((error instanceof Error || error instanceof DOMException) && error.name === "AbortError") return { failure: { ...detail, code: "ABORTED" } };
      return { failure: { ...detail, code: "RESPONSE_UNAVAILABLE" } };
    }
  };
  const jobs: { source: string; p: Promise<Observation> }[] = [];
  if (asset.coinbase) jobs.push({ source: "coinbase", p: timed("coinbase", `https://api.exchange.coinbase.com/products/${asset.coinbase}/ticker`, (d) => { const t=d as {price:string;time:string}; return {price:Number(t.price),eventAt:Date.parse(t.time)}; }) });
  if (asset.krakenRest) jobs.push({ source: "kraken", p: timed("kraken", `https://api.kraken.com/0/public/Trades?pair=${asset.krakenRest}&count=10`, latestKrakenTrade) });
  if (asset.bitstamp) jobs.push({ source: "bitstamp", p: timed("bitstamp", `https://www.bitstamp.net/api/v2/transactions/${asset.bitstamp}/?time=minute`, latestBitstampTrade) });
  const settled = await Promise.allSettled(jobs.map((x) => x.p));
  const quotes: SpotQuote[] = [];
  const failed: string[] = [];
  const responseFailures: Record<string, SpotResponseFailure> = {};
  settled.forEach((s, i) => {
    const source = jobs[i]!.source;
    if (s.status === "fulfilled") {
      if ("quote" in s.value) { quotes.push(s.value.quote); return; }
      responseFailures[source] = s.value.failure;
    } else responseFailures[source] = { code: "RESPONSE_UNAVAILABLE" };
    failed.push(source);
  });
  return { quotes, failed, responseFailures };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export interface Evidence { live: LiveInput; quotes: SpotQuote[]; failed: string[]; filled: number; disagreementPct: number | null; score: number; observedAt: number; barError: string | null; responseFailures?: Record<string, SpotResponseFailure> }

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
export async function serverEvidence(asset: AssetConfig, now: number): Promise<Evidence> {
  const [spot, barsResult] = await Promise.all([restSpot(asset), krakenBarsResult(asset, now)]);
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
  };
}
