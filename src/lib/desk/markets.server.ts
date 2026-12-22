// Loads the current open 15-minute Kalshi market per asset (public research reads).
import { ASSETS, type AssetConfig } from "./assets";
import type { MarketView } from "./types";
import { verifyRules } from "./forecast";
import { kalshiGet, sha256Hex } from "../kalshi.server";
import { pool } from "./pool";
import { selectCurrentMarket } from "./market-identity";

export interface RawMarket {
  ticker: string;
  title?: string;
  status: string;
  market_type?: string;
  strike_type?: string;
  open_time: string;
  close_time: string;
  floor_strike?: number | null;
  yes_ask_dollars?: string;
  no_ask_dollars?: string;
  yes_bid_dollars?: string;
  no_bid_dollars?: string;
  yes_ask_size_fp?: string;
  volume_fp?: string;
  rules_primary?: string;
  rules_secondary?: string;
  yes_sub_title?: string;
  no_sub_title?: string;
  result?: string;
  settlement_value_dollars?: string;
  settlement_bounds_type?: string;
  expiration_value?: string;
}

export const num = (v: string | number | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const ask = (v: string | undefined) => {
  const n = num(v);
  return n != null && n > 0 && n < 1 ? n : null;
};

export const rulesHash = (m: RawMarket) => sha256Hex(JSON.stringify([m.rules_primary, m.rules_secondary, m.yes_sub_title, m.no_sub_title]));

const tickerCache = new Map<string, { ticker: string; windowEnd: number }>();

type MarketRead = { body: { markets: RawMarket[] }; url: string; signed: boolean; fetchedAt: number };
const inFlightMarketReads = new Map<string, Promise<MarketRead>>();

// The desk and worker can request the same public listing concurrently. Share
// only an identical in-flight read within this runtime, never a completed quote.
export function readMarkets(path: string): Promise<MarketRead> {
  const existing = inFlightMarketReads.get(path);
  if (existing) return existing;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = Promise.race([
    kalshiGet<{ markets: RawMarket[] }>(path).then((r) => ({ ...r, fetchedAt: Date.now() })),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Kalshi market read timed out")), 20_000);
    }),
  ]).finally(() => {
    clearTimeout(timer);
    if (inFlightMarketReads.get(path) === request) inFlightMarketReads.delete(path);
  });
  inFlightMarketReads.set(path, request);
  return request;
}


async function toView(m: RawMarket, asset: AssetConfig, url: string, fetchedAt: number): Promise<MarketView> {
  const v = verifyRules(m, asset.series);
  return {
    asset: asset.id, series: asset.series, ticker: m.ticker, title: m.title ?? m.ticker, status: m.status,
    windowStart: Date.parse(m.open_time), windowEnd: Date.parse(m.close_time), reference: num(m.floor_strike),
    yesAsk: ask(m.yes_ask_dollars), noAsk: ask(m.no_ask_dollars), yesBid: ask(m.yes_bid_dollars), noBid: ask(m.no_bid_dollars),
    yesAskSize: num(m.yes_ask_size_fp), volume: num(m.volume_fp), rulesPrimary: m.rules_primary ?? "", rulesSha256: await rulesHash(m),
    yesDirection: v.yesDirection, mappingVerified: v.yesDirection != null && (m.status === "active" || m.status === "open"),
    verificationNote: v.note, settlementIndex: asset.settlementIndex, settlementAvgSec: asset.settlementAvgSec, sourceUrl: url, fetchedAt,
  };
}

export type MarketSnapshot = Readonly<{market: RawMarket; fetchedAt: number}>;

export async function loadMarkets(now: number, errors: string[], scope: "all" | "crypto" = "all",
  onSnapshot?: (series: string, snapshot: MarketSnapshot) => void): Promise<{ views: MarketView[]; signed: boolean }> {
  const assets = scope === "crypto" ? ASSETS.filter(a => a.kind === "crypto") : ASSETS;
  const cached = assets.map((a) => tickerCache.get(a.series)).filter((c): c is { ticker: string; windowEnd: number } => !!c && c.windowEnd > now);
  const raws = new Map<string, { m: RawMarket; url: string; fetchedAt: number }>();
  let signed = false;
  if (cached.length) {
    try {
      const r = await readMarkets(`/markets?tickers=${cached.map((c) => c.ticker).sort().join(",")}`);
      signed ||= r.signed;
      const { fetchedAt } = r;
      for (const a of assets) {
        const expected = tickerCache.get(a.series);
        if (!expected || !cached.some(c => c.ticker === expected.ticker)) continue;
        const m = selectCurrentMarket(r.body.markets, a.series, fetchedAt, expected.ticker);
        if (m) raws.set(a.series, { m, url: r.url, fetchedAt });
      }
    } catch (e) {
      errors.push(`Kalshi batch: ${(e as Error).message}`);
    }
  }
  const missing = assets.filter((a) => !raws.has(a.series));
  await pool(missing, scope === "crypto" ? 1 : 6, async (a) => {
    try {
      const r = await readMarkets(`/markets?series_ticker=${a.series}&status=open&limit=5`);
      signed ||= r.signed;
      const { fetchedAt } = r;
      const open = selectCurrentMarket(r.body.markets, a.series, fetchedAt);
      if (!open) {
        tickerCache.delete(a.series);
        errors.push(`${a.series}: no unique active 15-minute binary contract in listing`);
      }
      if (open) {
        raws.set(a.series, { m: open, url: `${r.url.split("?")[0]}/${open.ticker}`, fetchedAt });
        tickerCache.set(a.series, { ticker: open.ticker, windowEnd: Date.parse(open.close_time) });
      }
    } catch (e) {
      errors.push(`${a.series}: ${(e as Error).message}`);
    }
  });
  const views = await Promise.all(assets.flatMap((a) => { const r = raws.get(a.series); return r ? [toView(r.m, a, r.url, r.fetchedAt)] : []; }));
  // Another series lookup can span a rollover. Never return a contract that
  // expired while waiting for the rest of the batch.
  const completedAt = Date.now();
  const currentViews = views.filter((view) => {
    if (view.windowEnd > completedAt) return true;
    errors.push(`${view.series}: contract closed while quotes were loading`);
    return false;
  });
  if (onSnapshot) {
    for (const view of currentViews) {
      const raw = raws.get(view.series);
      if (raw && view.mappingVerified) onSnapshot(view.series, {market:raw.m,fetchedAt:raw.fetchedAt});
    }
  }
  return { views: currentViews, signed };
}
