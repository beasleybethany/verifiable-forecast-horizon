// Loads the current open 15-minute Kalshi market per asset (public research reads).
import { ASSETS, type AssetConfig, type AssetId } from "./assets";
import type { MarketView } from "./types";
import { verifyRules } from "./forecast";
import { assertPublicAvailable, kalshiGet, sha256Hex } from "../kalshi.server";
import { pool } from "./pool";
import { selectCurrentMarket } from "./market-identity";
import { captureTarget, resolveOfficialTarget } from "./official-target";

export interface RawMarket {
  ticker: string;
  title?: string;
  status: string;
  market_type?: string;
  strike_type?: string;
  open_time: string;
  close_time: string;
  floor_strike?: number | null;
  custom_strike?: unknown;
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
const inFlightMarketReads = new Map<string, { promise: Promise<MarketRead>; startedAt: number }>();

// Process-local reuse of exact paths or proven explicit-ticker subsets.
// Never refreshes the original receipt time.
const COMPLETED_QUOTE_TTL_MS = 1_000;
const COMPLETED_QUOTE_MAX_KEYS = 32;
const completedMarketReads = new Map<string, { result: MarketRead; expiresAt: number }>();

function cacheExpiry(result: MarketRead): number | null {
  if (!Array.isArray(result.body?.markets) || result.body.markets.length === 0) return null;
  let expiresAt = result.fetchedAt + COMPLETED_QUOTE_TTL_MS;
  for (const market of result.body.markets) {
    // A cache hit must never cross a returned market's opening or closing.
    // Reject malformed or expired listings instead of guessing its validity.
    if (!market || typeof market.ticker !== "string" || !market.ticker ||
        !["open", "active"].includes(market.status)) return null;
    const open = Date.parse(market.open_time), close = Date.parse(market.close_time);
    if (!Number.isFinite(open) || !Number.isFinite(close) || close <= open || close <= result.fetchedAt) return null;
    expiresAt = Math.min(expiresAt, close);
    if (open > result.fetchedAt) expiresAt = Math.min(expiresAt, open);
    else {
      // Do not reuse pre-checkpoint quotes across any market-minute boundary.
      const nextMinute = open + (Math.floor((result.fetchedAt - open) / 60_000) + 1) * 60_000;
      expiresAt = Math.min(expiresAt, nextMinute);
    }
  }
  return expiresAt;
}

function pruneCompleted(now: number) {
  for (const [key, saved] of completedMarketReads) {
    if (now < saved.result.fetchedAt || now >= saved.expiresAt) completedMarketReads.delete(key);
  }
}

// Only explicit ticker queries can share a completed superset. Listings,
// unrequested markets, duplicate IDs and partial responses are never reused.
function explicitTickers(path: string): string[] | null {
  const match = /^\/markets\?tickers=(KX[A-Z0-9-]+(?:,KX[A-Z0-9-]+)*)$/.exec(path);
  if (!match) return null;
  const tickers = match[1]!.split(",");
  return new Set(tickers).size === tickers.length ? tickers : null;
}

function projectTickerSubset(path: string, priorPath: string, result: MarketRead): MarketRead | undefined {
  const wanted = explicitTickers(path), prior = explicitTickers(priorPath);
  if (!wanted || !prior || !wanted.every(ticker => prior.includes(ticker))) return;
  const returned = result.body?.markets;
  if (!Array.isArray(returned) || returned.length !== prior.length ||
      new Set(returned.map(m => m?.ticker)).size !== prior.length ||
      !returned.every(m => m && prior.includes(m.ticker))) return;
  return { ...result, body: { ...result.body, markets: wanted.map(ticker => returned.find(m => m.ticker === ticker)!) } };
}

function completedTickerSubset(path: string): MarketRead | undefined {
  let best: MarketRead | undefined;
  for (const [priorPath, { result }] of completedMarketReads) {
    if (best && best.fetchedAt >= result.fetchedAt) continue;
    const projected = projectTickerSubset(path, priorPath, result);
    if (projected) best = projected;
  }
  return best;
}

// Wait only for a recently started explicit superset in this same minute.
// Never broaden the requested scope or attach a checkpoint to a pre-mark read.
function pendingTickerSubset(path: string, now: number): {priorPath: string; promise: Promise<MarketRead>; startedAt: number} | undefined {
  const wanted = explicitTickers(path);
  if (!wanted) return;
  for (const [priorPath, pending] of inFlightMarketReads) {
    const prior = explicitTickers(priorPath);
    if (prior && prior.length > wanted.length && wanted.every(ticker => prior.includes(ticker)) &&
        now >= pending.startedAt && now - pending.startedAt < COMPLETED_QUOTE_TTL_MS &&
        Math.floor(now / 60_000) === Math.floor(pending.startedAt / 60_000)) return { priorPath, ...pending };
  }
  return undefined;
}

// Exact in-flight requests and very recent complete explicit-ticker batches
// are shared between the desk and worker. No broadening of quote freshness.
export function readMarkets(path: string): Promise<MarketRead> {
  return readMarketsInternal(path, true);
}

function readMarketsInternal(path: string, allowPendingSubset: boolean): Promise<MarketRead> {
  try {
    assertPublicAvailable(); // Rate-limit AND network backoff take precedence over reuse.
  } catch (error) {
    completedMarketReads.clear();
    return Promise.reject(error);
  }
  pruneCompleted(Date.now());
  const existing = inFlightMarketReads.get(path);
  const now = Date.now();
  // A request started before the checkpoint boundary is not evidence of a
  // post-boundary quote, even if the provider responds afterward. Exact paths
  // obey the same minute rule as pending explicit supersets.
  if (existing && now >= existing.startedAt &&
      Math.floor(now / 60_000) === Math.floor(existing.startedAt / 60_000)) return existing.promise;
  const saved = completedMarketReads.get(path);
  const subset = completedTickerSubset(path);
  if (subset && (!saved || subset.fetchedAt > saved.result.fetchedAt)) return Promise.resolve(subset);
  if (saved) return Promise.resolve(saved.result);
  const pending = allowPendingSubset ? pendingTickerSubset(path, Date.now()) : undefined;
  if (pending) return pending.promise.then(result => {
    assertPublicAvailable();
    const expiresAt = cacheExpiry(result), now = Date.now();
    const projected = projectTickerSubset(path, pending.priorPath, result);
    if (projected && expiresAt !== null && now >= result.fetchedAt && now < expiresAt &&
        Math.floor(pending.startedAt / 60_000) === Math.floor(result.fetchedAt / 60_000)) return projected;
    // Malformed or expired batch: the original narrow request is still needed.
    // No retry after a provider failure, no chain of superset waits.
    return readMarketsInternal(path, false);
  });

  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = Promise.race([
    kalshiGet<{ markets: RawMarket[] }>(path).then((r) => ({ ...r, fetchedAt: Date.now() })),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Kalshi market read timed out")), 20_000);
    }),
  ]).then(result => {
    // Do not populate the cache if another public request triggered a cooldown
    // while this read was in flight. Preserve the actual response as received.
    try {
      assertPublicAvailable();
      const now = Date.now();
      const expiresAt = cacheExpiry(result);
      if (expiresAt !== null && now >= result.fetchedAt && now < expiresAt &&
          Math.floor(startedAt / 60_000) === Math.floor(result.fetchedAt / 60_000) &&
          inFlightMarketReads.get(path)?.promise === request) {
        pruneCompleted(now);
        while (completedMarketReads.size >= COMPLETED_QUOTE_MAX_KEYS) {
          const oldest = completedMarketReads.keys().next().value;
          if (oldest === undefined) break;
          completedMarketReads.delete(oldest);
        }
        completedMarketReads.set(path, { result, expiresAt });
      }
    } catch {
      completedMarketReads.clear();
    }
    return result;
  }).finally(() => {
    clearTimeout(timer);
    if (inFlightMarketReads.get(path)?.promise === request) inFlightMarketReads.delete(path);
  });
  inFlightMarketReads.set(path, {promise: request, startedAt});
  return request;
}


async function toView(m: RawMarket, asset: AssetConfig, url: string, fetchedAt: number): Promise<MarketView> {
  const v = verifyRules(m, asset.series);
  const official = resolveOfficialTarget(m, asset.series);
  const targetReference = captureTarget(official);
  // DOGE never falls back to the known-truncated top-level strike. Other series retain their
  // pre-existing target path when optional precision metadata was not corroborated.
  const reference = targetReference ? Number(targetReference.exact) : asset.id === "DOGE" ? null : num(m.floor_strike);
  return {
    asset: asset.id, series: asset.series, ticker: m.ticker, title: m.title ?? m.ticker, status: m.status,
    windowStart: Date.parse(m.open_time), windowEnd: Date.parse(m.close_time), reference, ...(targetReference ? { targetReference } : {}),
    yesAsk: ask(m.yes_ask_dollars), noAsk: ask(m.no_ask_dollars), yesBid: ask(m.yes_bid_dollars), noBid: ask(m.no_bid_dollars),
    yesAskSize: num(m.yes_ask_size_fp), volume: num(m.volume_fp), rulesPrimary: m.rules_primary ?? "", rulesSha256: await rulesHash(m),
    yesDirection: v.yesDirection, mappingVerified: v.yesDirection != null && (m.status === "active" || m.status === "open"),
    verificationNote: asset.id === "DOGE" && !official.ok ? v.note + "; exact target unavailable (" + official.reason + ")" : v.note, settlementIndex: asset.settlementIndex, settlementAvgSec: asset.settlementAvgSec, sourceUrl: url, fetchedAt,
  };
}

export type MarketSnapshot = Readonly<{market: RawMarket; fetchedAt: number}>;

export async function loadMarkets(now: number, errors: string[], scope: "all" | "crypto" | AssetId = "all",
  onSnapshot?: (series: string, snapshot: MarketSnapshot) => void): Promise<{ views: MarketView[]; signed: boolean }> {
  const assets = scope === "all" ? ASSETS : scope === "crypto" ? ASSETS.filter(a => a.kind === "crypto") : ASSETS.filter(a => a.id === scope);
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
