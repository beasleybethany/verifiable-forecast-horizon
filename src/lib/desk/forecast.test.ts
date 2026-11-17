import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MARKS, dueMark, ev, forecast, kalshiTakerFee, verifyRules, type MarketInput, type PriceInput } from "./forecast";

const now = Date.UTC(2026, 10, 17, 14, 26, 0); // 4:00 left in a 14:15–14:30 window
const market: MarketInput = {
  ticker: "KXBTC15M-26NOV170930-30",
  windowStart: Date.UTC(2026, 10, 17, 14, 15),
  windowEnd: Date.UTC(2026, 10, 17, 14, 30),
  reference: 65000,
  yesAsk: 0.5,
  noAsk: 0.51,
  yesDirection: "UP",
  mappingVerified: true,
  settlementAvgSec: 60,
};
const prices: PriceInput = { healthy: true, median: 65150, feedsLive: 3, spreadPct: 0.01, sigmaPerSqrtSec: 0.00005, sigmaSamples: 59, ema9: 65100, ema21: 65100, settleAvg60: 65150 };

describe("forecast gates", () => {
  it("issues BUY YES when net edge clears 5 points inside the 3–5 minute window", () => {
    const f = forecast({ market, config: DEFAULT_CONFIG, prices, now });
    expect(f.inTargetWindow).toBe(true);
    expect(f.netEdge!).toBeGreaterThanOrEqual(0.05);
    expect(f.signal).toBe("BUY YES");
  });

  it("returns NO BET outside the 3–5 minute window unless preview mode is on", () => {
    const early = Date.UTC(2026, 10, 17, 14, 20, 0); // 10:00 left
    expect(forecast({ market, config: DEFAULT_CONFIG, prices, now: early }).signal).toBe("NO BET");
    expect(forecast({ market, config: { ...DEFAULT_CONFIG, previewMode: true }, prices, now: early }).signal).not.toBe("NO BET");
  });

  it("returns NO BET when net edge is below 5 points", () => {
    const fair = forecast({ market, config: DEFAULT_CONFIG, prices, now }).pYes!;
    const priced = { ...market, yesAsk: Math.round(fair * 100) / 100, noAsk: Math.round((1 - fair) * 100) / 100 + 0.01 };
    const f = forecast({ market: priced, config: DEFAULT_CONFIG, prices, now });
    expect(f.netEdge!).toBeLessThan(0.05);
    expect(f.signal).toBe("NO BET");
  });

  it("returns NO BET when feeds are stale or the rules mapping is unverified", () => {
    expect(forecast({ market, config: DEFAULT_CONFIG, prices: { ...prices, healthy: false }, now }).signal).toBe("NO BET");
    expect(forecast({ market: { ...market, mappingVerified: false }, config: DEFAULT_CONFIG, prices, now }).signal).toBe("NO BET");
  });

  it("maps P(YES) through the verified YES direction instead of assuming YES = UP", () => {
    const up = forecast({ market, config: DEFAULT_CONFIG, prices, now });
    const down = forecast({ market: { ...market, yesDirection: "DOWN" }, config: DEFAULT_CONFIG, prices, now });
    expect(down.pYes).toBeCloseTo(1 - up.pYes!, 10);
  });
});

describe("costs", () => {
  it("charges Kalshi's taker fee ceil(0.07 × P × (1 − P)) per contract", () => {
    expect(kalshiTakerFee(0.5)).toBe(0.02);
    expect(kalshiTakerFee(0.1)).toBe(0.01);
    expect(kalshiTakerFee(1)).toBeNull();
  });
  it("ev is p − cost − fee − extra and null for non-finite inputs", () => {
    expect(ev(0.6, 0.5, 0.02, 0.01)).toBeCloseTo(0.07, 10);
    expect(ev(Number.NaN, 0.5, 0.02)).toBeNull();
  });
});

describe("checkpoints", () => {
  it("captures at 3, 6, 9 and 12 minutes with a 5000ms grace", () => {
    expect([...MARKS]).toEqual([3, 6, 9, 12]);
    const start = market.windowStart;
    expect(dueMark(start, 3, start + 3 * 60000 - 1)).toBeNull();
    expect(dueMark(start, 3, start + 3 * 60000 + 5000)?.missed).toBe(false);
    expect(dueMark(start, 3, start + 3 * 60000 + 5001)?.missed).toBe(true);
  });
});

describe("rules verification", () => {
  it("verifies YES = UP only for the official 'is at least … resolves to Yes' template", () => {
    const rules = "If the simple average of the sixty seconds of CF Benchmarks' BRTI before 9:30 AM EST is at least the simple average … then the market resolves to Yes.";
    expect(verifyRules({ ticker: "KXBTC15M-X", market_type: "binary", strike_type: "greater_or_equal", rules_primary: rules }, "KXBTC15M").yesDirection).toBe("UP");
    expect(verifyRules({ ticker: "KXETH15M-X", market_type: "binary", strike_type: "greater_or_equal", rules_primary: rules }, "KXBTC15M").yesDirection).toBeNull();
    expect(verifyRules({ ticker: "KXBTC15M-X", market_type: "binary", strike_type: "between", rules_primary: rules }, "KXBTC15M").yesDirection).toBeNull();
  });
});
