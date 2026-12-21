// Research benchmark only: one hypothetical contract, never an order.
import { hasFreshMarketQuote, kalshiTakerFee } from "./forecast";

export type Side = "YES" | "NO";
export const FAVORITE_POLICY = "two-sided-midpoint-one-contract-v1";
export const FAVORITE_WINDOW_MS = 900_000;
export const FAVORITE_MINUTE_MS = 660_000;

export type FavoriteSnapshot = {
  yesAsk: string | undefined; noAsk: string | undefined;
  yesBid: string | undefined; noBid: string | undefined;
  observedAt: number;
};

function units(raw: string | undefined): number | null {
  if (!raw || !/^0\.\d{1,4}$/.test(raw)) return null;
  const exact = Number(raw) * 10_000;
  const n = Math.round(exact);
  return n > 0 && n < 10_000 ? n : null;
}
export function planMarketFavorite(q: FavoriteSnapshot, capturedAt: number) {
  if (!hasFreshMarketQuote(q.observedAt, capturedAt)) return { reason: "Quote was stale or missing" } as const;
  const y = units(q.yesAsk), n = units(q.noAsk), yb = units(q.yesBid), nb = units(q.noBid);
  if (y === null || n === null || yb === null || nb === null || yb > y || nb > n || y + n < 10_000 || yb + nb > 10_000) {
    return { reason: "Two valid bid/ask pairs were not available" } as const;
  }
  if (y + yb === n + nb) return { reason: "No market favorite: midpoints tied" } as const;
  const side: Side = y + yb > n + nb ? "YES" : "NO";
  const askUnits = side === "YES" ? y : n;
  const fee = kalshiTakerFee(askUnits / 10_000);
  if (fee === null) return { reason: "Estimated fee unavailable" } as const;
  const feeUnits = Math.round(fee * 10_000);
  if (askUnits + feeUnits > 10_000) return { reason: "One contract exceeds $1 including estimated fees" } as const;
  return { side, askUnits, feeUnits, yesAskUnits: y, noAskUnits: n, yesBidUnits: yb, noBidUnits: nb };
}

export function scoreMarketFavorite(side: Side, result: Side, askUnits: number, feeUnits: number) {
  return (side === result ? 10_000 : 0) - askUnits - feeUnits;
}
