import { hasFreshMarketQuote } from "./forecast";
import type { MarketView } from "./types";

export type PaperSide = "YES" | "NO";
export const PAPER_START_CENTS = 100_000;

export function paperQuote(market: MarketView | undefined, side: PaperSide, action: "open" | "close", now: number, healthy: boolean): number | null {
  if (!healthy || !market || !market.mappingVerified || !/^KX(BTC|ETH|SOL|XRP|DOGE)15M-/.test(market.ticker)
    || !["open", "active"].includes(market.status) || !Number.isFinite(now) || !Number.isFinite(market.windowStart) || !Number.isFinite(market.windowEnd)
    || now < market.windowStart || now >= market.windowEnd || !hasFreshMarketQuote(market.fetchedAt, now)) return null;
  const price = action === "open" ? (side === "YES" ? market.yesAsk : market.noAsk) : (side === "YES" ? market.yesBid : market.noBid);
  if (price === null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  const cents = Math.round(price * 100);
  return cents >= 1 && cents <= 99 ? cents : null;
}
export function paperCost(price: number | null, count: number, cash: number): number | null {
  if (price === null || !Number.isInteger(price) || price < 1 || price > 99 || !Number.isInteger(count) || count < 1 || count > 10 || !Number.isFinite(cash)) return null;
  const cost = price * count;
  return cost <= cash ? cost : null;
}
