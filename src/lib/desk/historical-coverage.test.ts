import { describe, expect, it } from "vitest";
import { projectHistoricalCoverage, closedCandleLagMs, TRAINING_STORE_LAG_WARNING_MS } from "./historical-coverage";

const now = Date.parse("2026-12-02T18:00:03Z");

describe("public historical coverage", () => {
  it("keeps public coverage separate from raw data and rejects an unclosed candle", () => {
    const result = projectHistoricalCoverage({ candles: {
      BTC: { max: "2026-12-02T17:59:00Z", min: "internal", private: "internal" },
      ETH: { max: "2026-12-02T14:08:00Z" },
      SOL: { max: "2026-12-02T18:00:00Z" },
      DOGE: { max: "garbage" },
      OTHER: { max: "2026-12-02T17:59:00Z" },
    }, raw: "internal" }, now);
    expect(result?.assets).toEqual([
      { asset: "BTC", latest: "2026-12-02T17:59:00.000Z", status: "fresh" },
      { asset: "ETH", latest: "2026-12-02T14:08:00.000Z", status: "stale" },
      { asset: "SOL", latest: null, status: "unknown" },
      { asset: "XRP", latest: null, status: "missing" },
      { asset: "DOGE", latest: null, status: "unknown" },
    ]);
    expect(result?.checkedAt).toBe("2026-12-02T18:00:03.000Z");
    expect(JSON.stringify(result)).not.toMatch(/OTHER|internal/);
  });

  it("does not report missing history when the underlying read was unavailable", () => {
    expect(projectHistoricalCoverage(null, now)).toBe(null);
    expect(projectHistoricalCoverage({ candles: [] }, now)).toBe(null);
    expect(projectHistoricalCoverage({ candles: {} }, NaN)).toBe(null);
  });
});

it("measures persistence lag from the close, not the candle opening time",()=>{
  expect(closedCandleLagMs("2026-12-02T17:58:00Z","2026-12-02T18:00:12Z")).toBe(72_000);
  expect(closedCandleLagMs("2026-12-02T17:58:00Z","2026-12-02T18:00:30Z")).toBe(TRAINING_STORE_LAG_WARNING_MS);
  expect(closedCandleLagMs("2026-12-02T17:58:00Z","2026-12-02T18:00:30.001Z")).toBeGreaterThan(TRAINING_STORE_LAG_WARNING_MS);
  expect(closedCandleLagMs("2026-12-02T18:00:00Z","2026-12-02T18:00:30Z")).toBeNull();
  expect(closedCandleLagMs(null,"2026-12-02T18:00:30Z")).toBeNull();
  expect(closedCandleLagMs("bad timestamp","2026-12-02T18:00:30Z")).toBeNull();
});
