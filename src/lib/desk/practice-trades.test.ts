import { describe, expect, it } from "vitest";
import { capturePracticeTrade, parsePracticeTrades, practiceCost, practiceOutcome } from "./practice-trades";
import type { MarketView } from "./types";
import type { PublicRecord } from "./public-research";

const now = 1_800_000_000_000;
const market = { asset: "BTC", ticker: "TEST-BTC", rulesSha256: "test-hash", mappingVerified: true,
  status: "active", windowStart: now - 60_000, windowEnd: now + 60_000, fetchedAt: now - 100,
  yesAsk: 0.512, noAsk: 0.50 } as MarketView;
const trade = capturePracticeTrade(market, "YES", now, true)!;
const record = { asset: "BTC", ticker: market.ticker, rules_sha256: market.rulesSha256,
  window_start: new Date(market.windowStart).toISOString(), window_end: new Date(market.windowEnd).toISOString(),
  settled_at: new Date(market.windowEnd + 60_000).toISOString(), official_result: "YES" } as PublicRecord;

describe("browser-only practice trades", () => {
  it("captures one hypothetical ask with conservative costs", () => {
    expect(trade).toMatchObject({ side: "YES", price: 52, fee: 2, allowance: 1 });
    expect(practiceCost(trade)).toBe(55);
  });
  it("refuses stale, expired, unverified, missing and over-cap quotes", () => {
    for (const patch of [{ fetchedAt: now - 10 * 60_000 }, { windowEnd: now }, { mappingVerified: false },
      { noAsk: null }, { noAsk: 0.999 }, { status: "finalized" }]) {
      expect(capturePracticeTrade({ ...market, ...patch }, "NO", now, true)).toBeNull();
    }
  });
  it("scores only matching official evidence, and blocks contradictory results", () => {
    expect(practiceOutcome(trade, [record])).toBe("YES");
    expect(practiceOutcome(trade, [record, { ...record, official_result: "NO" }])).toBeNull();
    for (const patch of [{ rules_sha256: "other" }, { ticker: "different" }, { window_end: "different" }, { settled_at: null }]) {
      expect(practiceOutcome(trade, [{ ...record, ...patch }])).toBeNull();
    }
  });
  it("checks locally restored rows before displaying them", () => {
    expect(parsePracticeTrades(JSON.stringify([trade, { ...trade, fee: -1 }, null]))).toEqual([trade]);
    expect(parsePracticeTrades("not json")).toEqual([]);
  });
});
