// Server-side REST spot evidence used when the server records checkpoint predictions.
import type { AssetConfig } from "./desk/assets";
import type { Candle } from "./desk/types";
import { ema, realizedSigma, type PriceInput } from "./desk/forecast";

const T = 6000;

async function j(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "kalshi-edge-desk" }, signal: AbortSignal.timeout(T) });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r.json();
}

export async function coinbaseCandles(product: string, limit = 90): Promise<Candle[]> {
  const raw = (await j(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=60`)) as number[][];
  return raw
    .slice(0, limit)
    .filter((r) => r.length >= 6 && r.every(Number.isFinite))
    .map((r) => ({ t: r[0]! * 1000, l: r[1]!, h: r[2]!, o: r[3]!, c: r[4]!, v: r[5]! }))
    .reverse();
}

export async function restSpot(asset: AssetConfig): Promise<{ source: string; price: number }[]> {
  const jobs: Promise<{ source: string; price: number }>[] = [];
  if (asset.coinbase) jobs.push(j(`https://api.exchange.coinbase.com/products/${asset.coinbase}/ticker`).then((d) => ({ source: "coinbase", price: Number((d as { price: string }).price) })));
  if (asset.krakenRest) jobs.push(j(`https://api.kraken.com/0/public/Ticker?pair=${asset.krakenRest}`).then((d) => {
    const res = (d as { result: Record<string, { c: string[] }> }).result;
    const first = Object.values(res)[0];
    return { source: "kraken", price: Number(first?.c[0]) };
  }));
  if (asset.bitstamp) jobs.push(j(`https://www.bitstamp.net/api/v2/ticker/${asset.bitstamp}/`).then((d) => ({ source: "bitstamp", price: Number((d as { last: string }).last) })));
  const settled = await Promise.allSettled(jobs);
  return settled.flatMap((s) => (s.status === "fulfilled" && Number.isFinite(s.value.price) && s.value.price > 0 ? [s.value] : []));
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

export function emasFromCandles(candles: Candle[]) {
  let e9: number | null = null;
  let e21: number | null = null;
  for (const c of candles) {
    e9 = ema(e9, c.c, 60_000, 9 * 60_000);
    e21 = ema(e21, c.c, 60_000, 21 * 60_000);
  }
  return { ema9: e9, ema21: e21 };
}

export async function serverPriceInput(asset: AssetConfig): Promise<{ prices: PriceInput; sources: { source: string; price: number }[] }> {
  if (asset.kind !== "crypto" || !asset.coinbase) {
    return { prices: { healthy: false, median: null, feedsLive: 0, spreadPct: null, sigmaPerSqrtSec: null, sigmaSamples: 0, ema9: null, ema21: null, settleAvg60: null }, sources: [] };
  }
  const [sources, candles] = await Promise.all([restSpot(asset), coinbaseCandles(asset.coinbase, 60).catch(() => [] as Candle[])]);
  const med = median(sources.map((s) => s.price));
  const vals = sources.map((s) => s.price);
  const spreadPct = med && vals.length > 1 ? ((Math.max(...vals) - Math.min(...vals)) / med) * 100 : null;
  const { sigma, samples } = realizedSigma(candles.map((c) => c.c), 60);
  const { ema9, ema21 } = emasFromCandles(candles);
  return {
    prices: { healthy: sources.length >= 2 && med != null, median: med, feedsLive: sources.length, spreadPct, sigmaPerSqrtSec: sigma, sigmaSamples: samples, ema9, ema21, settleAvg60: med },
    sources,
  };
}
