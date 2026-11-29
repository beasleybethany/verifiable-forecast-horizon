import { describe, expect, it } from "vitest";
import { selectCurrentMarket, isCurrentMarket } from "./market-identity";
const start = Date.UTC(2026, 10, 28, 18);
const series = "KXBTC15M";
const now = start + 60_000;
const market = { ticker: series + "-EXAMPLE", market_type: "binary", status: "active", open_time: new Date(start).toISOString(), close_time: new Date(start + 900_000).toISOString() };
describe("consolidated contract identity", () => {
  it("accepts exactly the active binary 15-minute contract including opening boundary", () => {
    expect(selectCurrentMarket([market], series, start)).toBe(market);
    expect(selectCurrentMarket([market], series, start + 899_999)).toBe(market);
    expect(selectCurrentMarket([market], series, start + 900_000)).toBeNull();
  });
  it.each([
    { status: "paused" }, { status: "finalized" }, { market_type: "scalar" },
    { ticker: "KXETH15M-OTHER" }, { ticker: series + "-" },
    { open_time: "invalid" }, { open_time: new Date(now + 1).toISOString() },
    { close_time: new Date(start + 899_999).toISOString() },
    { close_time: new Date(start + 900_001).toISOString() },
  ])("rejects wrong identity, state or time: %j", (override) => {
    expect(isCurrentMarket({ ...market, ...override }, series, now)).toBe(false);
  });
  it("refuses ambiguous or duplicate active listings instead of choosing the first", () => {
    expect(selectCurrentMarket([market, { ...market, ticker: series + "-OTHER" }], series, now)).toBeNull();
    expect(selectCurrentMarket([market, { ...market }], series, now)).toBeNull();
  });
  it("selects the sole valid current contract, not an adjacent or wrong-series market", () => {
    const prior = { ...market, ticker: series + "-PRIOR", open_time: new Date(start - 900_000).toISOString(), close_time: new Date(start).toISOString() };
    expect(selectCurrentMarket([prior, { ...market, ticker: "KXETH15M-OTHER" }, market], series, now)).toBe(market);
  });
  it("fails closed on mismatched cached ticker, invalid clock or malformed rows", () => {
    expect(selectCurrentMarket([market], series, now, series + "-OTHER")).toBeNull();
    expect(selectCurrentMarket([market], series, now, market.ticker)).toBe(market);
    expect(selectCurrentMarket([market], series, NaN)).toBeNull();
    expect(selectCurrentMarket([null, {}, market], series, now)).toBe(market);
    expect(selectCurrentMarket(null, series, now)).toBeNull();
  });
});
