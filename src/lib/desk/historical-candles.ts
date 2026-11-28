import type { Candle } from "./types";

export const MINUTE_MS = 60_000;

/** Historical candles are immutable once inserted. Never store an unfinished
 * minute, a future timestamp or a malformed OHLCV observation as history. */
export function closedCandleRange(start: number, end: number, asOf: number): { start: number; end: number } | null {
  if (![start, end, asOf].every(Number.isFinite)) return null;
  const first = Math.ceil(start / MINUTE_MS) * MINUTE_MS;
  const last = Math.floor(Math.min(end, asOf) / MINUTE_MS) * MINUTE_MS;
  return first < last ? { start: first, end: last } : null;
}

export function isClosedHistoricalCandle(c: Candle, range: { start: number; end: number }): boolean {
  return Number.isSafeInteger(c.t) && c.t % MINUTE_MS === 0 && c.t >= range.start &&
    c.t + MINUTE_MS <= range.end &&
    [c.o, c.h, c.l, c.c, c.v].every(Number.isFinite) &&
    c.l > 0 && c.o >= c.l && c.o <= c.h && c.c >= c.l && c.c <= c.h && c.v >= 0;
}
