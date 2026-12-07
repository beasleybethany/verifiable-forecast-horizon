import type { Candle } from "./types";
import { hasFreshClosedCandle, MINUTE_MS } from "./history-recovery";

export function validCandle(c: Candle): boolean {
  return Number.isSafeInteger(c.t) && c.t % MINUTE_MS === 0 &&
    [c.o,c.h,c.l,c.c,c.v].every(Number.isFinite) &&
    Math.min(c.o,c.h,c.l,c.c) > 0 && c.v >= 0 &&
    c.l <= Math.min(c.o,c.c) && c.h >= Math.max(c.o,c.c);
}
/** Exclude invalid, duplicate and unfinished bars; never invent a missing price. */
export function closedCandles(rows: Candle[], now: number): Candle[] {
  const duplicate = new Set<number>();
  const seen = new Map<number, Candle>();
  for (const c of rows) {
    if (!validCandle(c) || c.t + MINUTE_MS > now) continue;
    if (seen.has(c.t)) duplicate.add(c.t);
    seen.set(c.t, c);
  }
  return [...seen.values()].filter(c => !duplicate.has(c.t)).sort((a,b) => a.t - b.t);
}
export function hasFreshLookback(rows: Candle[], now: number, count = 61): boolean {
  if (rows.length < count || !hasFreshClosedCandle(rows.at(-1)?.t, now)) return false;
  const tail = rows.slice(-count);
  return tail.every((c,i) => validCandle(c) && (i === 0 || c.t - tail[i-1]!.t === MINUTE_MS));
}
