import { describe, expect, it } from "vitest";
import { closedCandleRange, isClosedHistoricalCandle, MINUTE_MS } from "./historical-candles";
import type { Candle } from "./types";
const start = Date.UTC(2026, 10, 27, 12);
const candle: Candle = { t: start, o: 100, h: 103, l: 99, c: 101, v: 5 };
const range = { start, end: start + MINUTE_MS };
describe("closed historical candle eligibility", () => {
  it("rounds the range inward and never includes the active minute", () => {
    expect(closedCandleRange(start, start + 90_000, start + 90_000)).toEqual(range);
    expect(closedCandleRange(start - 1, start + 120_000, start + 90_000)).toEqual(range);
    expect(closedCandleRange(start + 1, start + 90_000, start + 90_000)).toBeNull();
    expect(closedCandleRange(start, start + 59_999, start + 60_000)).toBeNull();
    expect(closedCandleRange(start, start + 60_000, start + 60_000)).toEqual(range);
    expect(closedCandleRange(start, start + 60_000, NaN)).toBeNull();
  });
  it("accepts the last fully closed minute and rejects the next", () => {
    expect(isClosedHistoricalCandle(candle, range)).toBe(true);
    expect(isClosedHistoricalCandle({ ...candle, t: start + MINUTE_MS }, range)).toBe(false);
    expect(isClosedHistoricalCandle({ ...candle, t: start - MINUTE_MS }, range)).toBe(false);
    expect(isClosedHistoricalCandle({ ...candle, t: start + 1 }, range)).toBe(false);
  });
  it.each([{ o: NaN }, { h: Infinity }, { l: 0 }, { c: 104 }, { h: 98 }, { v: -1 }, { t: Infinity }])("rejects malformed observations %#", (bad) => {
    expect(isClosedHistoricalCandle({ ...candle, ...bad }, range)).toBe(false);
  });
  it("permits a real zero-volume observation without inventing missing bars", () => {
    expect(isClosedHistoricalCandle({ ...candle, v: 0 }, range)).toBe(true);
  });
});
