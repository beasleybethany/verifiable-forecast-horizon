// Server-side REST market evidence: exchange spot quotes, Kraken 1m bars (live features), Coinbase history (training).
import type { AssetConfig } from "./desk/assets";
import type { Candle } from "./desk/types";
import { fillGaps, type Bar } from "./desk/features";
import type { LiveInput } from "./desk/forecast";

import { ProviderHttpError, rateLimitHeaders } from "./desk/history-cooldown";

const T = 6000;

async function j(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "kalshi-edge-desk" }, signal: AbortSignal.timeout(T) });
  if (!r.ok) throw new ProviderHttpError(new URL(url).host, r.status, r.status === 429 ? r.headers.get("Retry-After") : null, r.status === 429 ? rateLimitHeaders(r.headers) : {});
  return r.json();
}

const cbRow = (r: number[]): Candle => ({ t: r[0]! * 1000, l: r[1]!, h: r[2]!, o: r[3]!, c: r[4]!, v: r[5]! });

export async function coinbaseCandles(product: string, limit = 90): Promise<Candle[]> {
  const raw = (await j(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=60`)) as number[][];
  return raw.slice(0, limit).filter((r) => r.length >= 6 && r.every(Number.isFinite)).map(cbRow).reverse();
}

/** Up to 300 one-minute Coinbase candles in [startMs, endMs). */
export async function coinbaseRange(product: string, startMs: number, endMs: number): Promise<Candle[]> {
  const q = `granularity=60&start=${new Date(startMs).toISOString()}&end=${new Date(endMs).toISOString()}`;
  const raw = (await j(`https://api.exchange.coinbase.com/products/${product}/candles?${q}`)) as number[][];
  return raw.filter((r) => r.length >= 6 && r.every(Number.isFinite)).map(cbRow).filter((c) => c.t >= startMs && c.t < endMs).sort((a, b) => a.t - b.t);
}

/** Kraken 1m OHLC (fresh, ~720 bars). Returns closed bars (gap-filled) and the in-progress bar. */
export async function krakenBars(asset: AssetConfig, now: number): Promise<{ bars: Bar[]; current: Bar | null; filled: number }> {
  if (!asset.krakenRest) return { bars: [], current: null, filled: 0 };
  const d = (await j(`https://api.kraken.com/0/public/OHLC?pair=${asset.krakenRest}&interval=1`)) as { error?: string[]; result?: Record<string, unknown> };
  if (d.error?.length) throw new Error(`kraken ${d.error.join(",")}`);
  const key = Object.keys(d.result ?? {}).find((k) => k !== "last");
  const rows = (key ? (d.result![key] as (string | number)[][]) : []).map((r) => ({ t: Number(r[0]) * 1000, o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[6]) }));
  const closed = rows.filter((b) => b.t + 60_000 <= now && [b.o, b.h, b.l, b.c, b.v].every(Number.isFinite));
  const current = rows.find((b) => b.t + 60_000 > now) ?? null;
  const { bars, filled } = fillGaps(closed);
  return { bars, current, filled };
}

export async function krakenBarsResult(asset: AssetConfig, now: number): Promise<{ value: { bars: Bar[]; current: Bar | null; filled: number }; error: string | null }> {
  try {
    return { value: await krakenBars(asset, now), error: null };
  } catch (error) {
    return { value: { bars: [], current: null, filled: 0 }, error: error instanceof Error ? error.message : String(error) };
  }
}

export interface SpotQuote { source: string; price: number; latencyMs: number }

export async function restSpot(asset: AssetConfig): Promise<{ quotes: SpotQuote[]; failed: string[] }> {
  const timed = async (source: string, url: string, pick: (d: unknown) => number): Promise<SpotQuote> => {
    const t0 = Date.now();
    const d = await j(url);
    return { source, price: pick(d), latencyMs: Date.now() - t0 };
  };
  const jobs: { source: string; p: Promise<SpotQuote> }[] = [];
  if (asset.coinbase) jobs.push({ source: "coinbase", p: timed("coinbase", `https://api.exchange.coinbase.com/products/${asset.coinbase}/ticker`, (d) => Number((d as { price: string }).price)) });
  if (asset.krakenRest) jobs.push({ source: "kraken", p: timed("kraken", `https://api.kraken.com/0/public/Ticker?pair=${asset.krakenRest}`, (d) => Number(Object.values((d as { result: Record<string, { c: string[] }> }).result)[0]?.c[0])) });
  if (asset.bitstamp) jobs.push({ source: "bitstamp", p: timed("bitstamp", `https://www.bitstamp.net/api/v2/ticker/${asset.bitstamp}/`, (d) => Number((d as { last: string }).last)) });
  const settled = await Promise.allSettled(jobs.map((x) => x.p));
  const quotes: SpotQuote[] = [];
  const failed: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled" && Number.isFinite(s.value.price) && s.value.price > 0) quotes.push(s.value);
    else failed.push(jobs[i]!.source);
  });
  return { quotes, failed };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export interface Evidence { live: LiveInput; quotes: SpotQuote[]; failed: string[]; filled: number; disagreementPct: number | null; score: number; observedAt: number; barError: string | null }

/**
 * Treat REST round-trip latency as a conservative freshness proxy. The providers'
 * payloads do not expose a consistent quote timestamp, so this cannot prove upstream
 * quote age; slow or missing critical Coinbase/Kraken responses fail closed.
 */
export function spotFeedList(
  asset: Pick<AssetConfig, "coinbase" | "krakenRest" | "bitstamp">,
  quotes: SpotQuote[],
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
      ageSec: quote ? quote.latencyMs / 1000 : Number.POSITIVE_INFINITY,
      critical: name === "coinbase" || name === "kraken",
    };
  });
}

/** Server-side evidence for one crypto asset at a checkpoint: 3-exchange composite + Kraken closed bars. */
export async function serverEvidence(asset: AssetConfig, now: number): Promise<Evidence> {
  const [spot, barsResult] = await Promise.all([restSpot(asset), krakenBarsResult(asset, now)]);
  const kb = barsResult.value;
  const vals = spot.quotes.map((q) => q.price);
  const med = median(vals);
  const disagreementPct = med && vals.length > 1 ? ((Math.max(...vals) - Math.min(...vals)) / med) * 100 : null;
  const score = Math.max(0, Math.min(100, 100 - spot.failed.length * 25 - (barsResult.error ? 40 : 0) - Math.min(30, kb.filled * 3) - Math.min(30, (disagreementPct ?? 0) * 100) - (kb.bars.length < 61 ? 40 : 0)));
  return {
    observedAt: Date.now(), // Actual completion time of the exchange evidence requests, not the scheduled mark time.
    live: { healthy: spot.quotes.length >= 2 && med != null, median: med, feedsLive: spot.quotes.length, spreadPct: disagreementPct, feedList: spotFeedList(asset, spot.quotes), bars: kb.bars },
    quotes: spot.quotes,
    failed: spot.failed,
    filled: kb.filled,
    disagreementPct,
    score,
    barError: barsResult.error,
  };
}
