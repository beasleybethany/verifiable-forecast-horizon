import { KalshiError, kalshiGet, sha256Hex } from "../kalshi.server";
import type { Database } from "@/integrations/supabase/types";
import { ASSETS } from "./assets";
import { EXPANDED_SERIES } from "./expanded-coverage";
import { hasFreshMarketQuote, verifyRules } from "./forecast";
import { selectCurrentMarket } from "./market-identity";
import { readMarkets, type RawMarket, type MarketSnapshot } from "./markets.server";
import { FAVORITE_MINUTE_MS, FAVORITE_POLICY, FAVORITE_WINDOW_MS, planMarketFavorite } from "./market-favorite";
import { pool } from "./pool";
import { iso, type Admin } from "./server/admin";

const SERIES = [...ASSETS, ...EXPANDED_SERIES.map(({asset, series}) => ({id: asset, series}))];
type Table = Database["public"]["Tables"]["market_favorite_paper"];

export function favoriteEnabled() {
  return process.env["PAPER_MARKET_FAVORITE"] === "on";
}

// Persist a bounded reason, never a provider message, body, token or URL.
// Historic generic skips remain unchanged; this applies to new receipts only.
function captureFailureReason(error: unknown): string {
  if (error instanceof KalshiError) {
    if (error.status === 429) return "Kalshi HTTP 429 or active rate-limit cooldown";
    if (error.status === -1) return "Kalshi network unavailable or transport cooldown";
    if (error.status >= 500 && error.status < 600) return "Kalshi provider HTTP 5xx";
    if (error.status >= 400 && error.status < 500) return "Kalshi provider HTTP 4xx other than 429";
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.message === "Kalshi market read timed out")) return "Kalshi market read timed out";
  if (error instanceof Error && error.name === "AbortError") return "Kalshi market read aborted";
  if (error instanceof SyntaxError) return "Kalshi response parse failed";
  return "Benchmark capture failed: unclassified";
}

function rulesFingerprint(m: RawMarket) {
  return sha256Hex(JSON.stringify([m.rules_primary, m.rules_secondary, m.strike_type, m.floor_strike]));
}

/** Paper-scope only. Never write to model records or call a broker. */
export async function captureMarketFavorites(admin: Admin, startedAt: number,
  snapshots?: ReadonlyMap<string,MarketSnapshot>) {
  const start = Math.floor(startedAt / FAVORITE_WINDOW_MS) * FAVORITE_WINDOW_MS;
  const end = start + FAVORITE_WINDOW_MS;
  if (startedAt < start + FAVORITE_MINUTE_MS || startedAt >= start + FAVORITE_MINUTE_MS + 55_000) return { entries: 0, skipped: 0 };
  const rows: Table["Insert"][] = [];
  await pool(SERIES, 4, async ({id, series}) => {
    const base = { series, asset: id, window_start: iso(start), window_end: iso(end), policy: FAVORITE_POLICY };
    const skip = (reason: string) => {
      const at = Date.now();
      if (at < end) rows.push({ ...base, captured_at: iso(at), skip_reason: reason });
    };
    if (Date.now() >= start + FAVORITE_MINUTE_MS + 55_000) return skip("No capture within the paper decision window");
    try {
      const saved = snapshots?.get(series);
      // Same invocation only. An old or mismatched snapshot never counts as fresh.
      const reuse = saved && hasFreshMarketQuote(saved.fetchedAt,Date.now()) &&
        saved.fetchedAt >= start+FAVORITE_MINUTE_MS &&
        Date.parse(saved.market.open_time)===start && Date.parse(saved.market.close_time)===end &&
        selectCurrentMarket([saved.market],series,saved.fetchedAt)?.ticker===saved.market.ticker;
      const response = reuse ? {fetchedAt:saved.fetchedAt, body:{markets:[saved.market]}}
        : await readMarkets(`/markets?series_ticker=${series}&status=open&limit=5`);
      const quoteAt = response.fetchedAt;
      const m = selectCurrentMarket(response.body.markets, series, quoteAt);
      if (!m || Date.parse(m.open_time) !== start || Date.parse(m.close_time) !== end) return skip("No unique active 15-minute contract for this window");
      if (!verifyRules(m, series).yesDirection || !(typeof m.floor_strike === "number" && Number.isFinite(m.floor_strike) && m.floor_strike > 0)) {
        return skip("Contract rules or reference price were not verified");
      }
      const fingerprint = await rulesFingerprint(m);
      const capturedAt = Date.now();
      if (capturedAt >= start + FAVORITE_MINUTE_MS + 55_000) return skip("No capture within the paper decision window");
      const plan = planMarketFavorite({yesAsk:m.yes_ask_dollars,noAsk:m.no_ask_dollars,yesBid:m.yes_bid_dollars,noBid:m.no_bid_dollars,observedAt:quoteAt},capturedAt);
      if ("reason" in plan) return skip(plan.reason);
      rows.push({ ...base, ticker: m.ticker, quote_at: iso(quoteAt), captured_at: iso(capturedAt), rules_hash: fingerprint,
        side: plan.side, ask_units: plan.askUnits, fee_units: plan.feeUnits, yes_ask_units: plan.yesAskUnits,
        no_ask_units: plan.noAskUnits, yes_bid_units: plan.yesBidUnits, no_bid_units: plan.noBidUnits });
    } catch (error) {
      skip(captureFailureReason(error));
    }
  });
  if (!rows.length) return { entries: 0, skipped: 0 };
  const {error,data} = await admin.from("market_favorite_paper").upsert(rows, {onConflict:"series,window_start",ignoreDuplicates:true})
    .select("side").abortSignal(AbortSignal.timeout(8000));
  if (error) throw new Error("Benchmark entries not saved");
  const entries = (data ?? []).filter(row => row.side !== null).length;
  return { entries, skipped: (data ?? []).length - entries };
}

export async function settleMarketFavorites(admin: Admin, now: number) {
  const {data,error} = await admin.from("market_favorite_paper")
    .select("series,window_start,window_end,ticker,rules_hash")
    .is("official_result",null).not("side","is",null).lt("window_end",iso(now-20_000))
    // Prioritize the least recently checked row to avoid starvation.
    .order("last_checked_at",{ascending:true,nullsFirst:true}).order("window_end",{ascending:true}).limit(36).abortSignal(AbortSignal.timeout(8000));
  if (error) throw new Error("Benchmark settlement candidates unavailable");
  const tickers = [...new Set((data ?? []).flatMap(row=>row.ticker?[row.ticker]:[]))];
  if (!tickers.length) return {settled:0};
  const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?tickers=${tickers.join(",")}`);
  const markets = Array.isArray(r.body.markets) ? r.body.markets : [];
  let settled = 0;
  const results = await pool(data ?? [], 4, async row => {
    const check = await admin.from("market_favorite_paper").update({last_checked_at:iso(now)})
      .eq("series",row.series).eq("window_start",row.window_start).is("official_result",null).abortSignal(AbortSignal.timeout(8000));
    if (check.error) throw new Error("Benchmark settlement check not saved");
    const matches = markets.filter(m => m.ticker === row.ticker);
    if (matches.length !== 1) return;
    const m = matches[0]!;
    if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no") ||
      (m.settlement_bounds_type && m.settlement_bounds_type !== "default") ||
      Date.parse(m.open_time) !== Date.parse(row.window_start) || Date.parse(m.close_time) !== Date.parse(row.window_end) ||
      !verifyRules(m,row.series).yesDirection || await rulesFingerprint(m) !== row.rules_hash) return;
    const result = m.result === "yes" ? "YES" : "NO";
    const value = m.settlement_value_dollars;
    if (value && Number(value) !== (result === "YES" ? 1 : 0)) return;
    const update = await admin.from("market_favorite_paper").update({official_result:result,settled_at:iso(Date.now())})
      .eq("series",row.series).eq("window_start",row.window_start).eq("ticker",row.ticker!)
      .eq("rules_hash",row.rules_hash!).is("official_result",null).select("series").abortSignal(AbortSignal.timeout(8000));
    if (update.error) throw new Error("Benchmark settlement not saved");
    settled += update.data.length;
  });
  if (results.some(result => result.status === "rejected")) throw new Error("Benchmark settlement partially failed");
  return {settled};
}
