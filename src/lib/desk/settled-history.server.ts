// Bounded, paper-only repair of official historical outcome labels.
// Reuses provider cooldown and adds new rows only; never calls train or orders.
import { ASSETS, type AssetConfig } from "./assets";
import { verifyRules } from "./forecast";
import { kalshiGet, kalshiPublicCooldownMs } from "../kalshi.server";
import { num, rulesHash, type RawMarket } from "./markets.server";
import type { Admin } from "./server/admin";

const WINDOW_MS = 15 * 60_000;
const SLICE_MS = 36 * 3600_000;
const CRYPTO = ASSETS.filter(a => a.kind === "crypto");

// One asset and one 36-hour slice per round, with a full rotation every
// 15 rounds. All slices cover the original 4.5-day training horizon.
export function historyPlan(startedAt: number, now: number) {
  if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(now) || now < startedAt) return null;
  const minute = new Date(startedAt).getUTCMinutes() % 15;
  const age = now % 60_000;
  if (minute !== 13 || Math.floor(now / 60_000) !== Math.floor(startedAt / 60_000) || age > 25_000) return null;
  const slot = Math.floor(startedAt / WINDOW_MS) % (CRYPTO.length * 3);
  const asset = CRYPTO[slot % CRYPTO.length]!;
  const slice = Math.floor(slot / CRYPTO.length);
  const end = Math.floor(startedAt / WINDOW_MS) * WINDOW_MS - slice * SLICE_MS;
  const start = end - SLICE_MS;
  return { asset, start, end };
}

export function historicalMarketPath(asset: AssetConfig, start: number, end: number) {
  // Kalshi's close-time filters cannot be combined with status=settled.
  // Query by close time only; enforce finalized status locally.
  return "/markets?" + new URLSearchParams({
    series_ticker: asset.series, min_close_ts: String(start / 1000),
    max_close_ts: String(end / 1000), limit: "200",
  }).toString();
}

export async function verifiedHistoricalRows(markets: RawMarket[], asset: AssetConfig, start: number, end: number) {
  const rows = [];
  const tickers = new Set<string>();
  const closes = new Set<number>();
  let rejected = 0;
  for (const m of markets) {
    const open = Date.parse(m.open_time), close = Date.parse(m.close_time);
    const strike = num(m.floor_strike), expiration = num(m.expiration_value);
    const v = verifyRules(m, asset.series);
    const eligible = m.status === "finalized" && (m.result === "yes" || m.result === "no") &&
      v.yesDirection != null && Number.isSafeInteger(open) && Number.isSafeInteger(close) &&
      close - open === WINDOW_MS && close % WINDOW_MS === 0 && close > start && close <= end &&
      strike != null && strike > 0 && expiration != null && expiration > 0 &&
      ((m.result === "yes") === (v.yesDirection === "UP" ? expiration >= strike : expiration < strike));
    if (!eligible) { rejected++; continue; }
    if (tickers.has(m.ticker) || closes.has(close)) throw new Error("Duplicate official historical window");
    tickers.add(m.ticker); closes.add(close);
    rows.push({ ticker: m.ticker, asset: asset.id, series: asset.series, open_time: m.open_time,
      close_time: m.close_time, strike, expiration_value: expiration, result: m.result!,
      yes_direction: v.yesDirection!, rules_sha256: await rulesHash(m) });
  }
  return { rows, rejected };
}

export async function repairSettledHistory(admin: Admin, startedAt: number, now = Date.now()) {
  const plan = historyPlan(startedAt, now);
  if (!plan || kalshiPublicCooldownMs(now) > 0) return { status: "deferred", inserted: 0 };
  const { asset, start, end } = plan;
  const { body } = await kalshiGet<{ markets: RawMarket[]; cursor?: string }>(historicalMarketPath(asset, start, end));
  if (!Array.isArray(body.markets) || body.cursor || body.markets.length >= 200) throw new Error("Incomplete bounded settlement history response");
  const { rows, rejected } = await verifiedHistoricalRows(body.markets, asset, start, end);
  if (!rows.length) throw new Error("No verified finalized windows in bounded settlement response");
  // Do not continue past this minute's budget; the next worker must not wait.
  if (Date.now() >= Math.floor(startedAt / 60_000) * 60_000 + 40_000) return { status: "deferred", inserted: 0 };
  const { data, error } = await admin.from("kalshi_windows").upsert(rows, { onConflict: "ticker", ignoreDuplicates: true })
    .select("ticker").abortSignal(AbortSignal.timeout(4000));
  if (error || !data) throw new Error("Official settlement history persistence unavailable");
  return { status: "complete", asset: asset.id, from: new Date(start).toISOString(), to: new Date(end).toISOString(),
    fetched: body.markets.length, verified: rows.length, rejected, inserted: data.length };
}
