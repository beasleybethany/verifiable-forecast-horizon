import { feeFor, hasFreshMarketQuote, DEFAULT_CONFIG } from "./forecast";
import type { PublicRecord } from "./public-research";
import type { MarketView } from "./types";

export type PracticeSide = "YES" | "NO";
export type PracticeTrade = {
  ticker: string; asset: string; rules: string; start: number; end: number;
  captured: number; side: PracticeSide; price: number; fee: number; allowance: number;
};

export function capturePracticeTrade(market: MarketView | undefined, side: PracticeSide, now: number, feeVerified: boolean): PracticeTrade | null {
  if (!market?.mappingVerified || !market.rulesSha256 || !market.ticker ||
      !["active", "open"].includes(market.status) || !(market.windowStart <= now && now < market.windowEnd) ||
      !hasFreshMarketQuote(market.fetchedAt, now)) return null;
  const ask = side === "YES" ? market.yesAsk : market.noAsk;
  const fee = feeFor(ask, feeVerified);
  if (ask == null || fee == null) return null;
  // One hypothetical contract; round costs up rather than suggesting a better fill.
  const price = Math.ceil(ask * 100 - 1e-9);
  const feeCents = Math.ceil(fee * 100 - 1e-9);
  const allowance = Math.ceil(DEFAULT_CONFIG.extraCost * 100 - 1e-9);
  if (price <= 0 || price + feeCents + allowance > 100) return null;
  return { ticker: market.ticker, asset: market.asset, rules: market.rulesSha256,
    start: market.windowStart, end: market.windowEnd, captured: now, side, price, fee: feeCents, allowance };
}

export function practiceOutcome(trade: PracticeTrade, records: readonly PublicRecord[]): PracticeSide | null {
  const exact = records.filter(r => r.ticker === trade.ticker && r.asset === trade.asset &&
    r.rules_sha256 === trade.rules && Date.parse(r.window_start) === trade.start && Date.parse(r.window_end) === trade.end &&
    r.settled_at != null && Date.parse(r.settled_at) >= trade.end &&
    (r.official_result === "YES" || r.official_result === "NO"));
  const result = exact[0]?.official_result;
  return (result === "YES" || result === "NO") && exact.every(r => r.official_result === result) ? result : null;
}

export function practiceCost(t: PracticeTrade): number { return t.price + t.fee + t.allowance; }

export function parsePracticeTrades(raw: string | null): PracticeTrade[] {
  if (!raw) return [];
  try {
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, 50).filter((v): v is PracticeTrade => {
      if (!v || typeof v !== "object") return false;
      const t = v as PracticeTrade;
      return [t.ticker, t.asset, t.rules].every(s => typeof s === "string" && s.length > 0 && s.length < 200) &&
        (t.side === "YES" || t.side === "NO") &&
        [t.start, t.end, t.captured, t.price, t.fee, t.allowance].every(Number.isSafeInteger) &&
        t.start <= t.captured && t.captured < t.end &&
        t.price > 0 && t.fee >= 0 && t.allowance >= 0 && practiceCost(t) <= 100;
    });
  } catch { return []; }
}
