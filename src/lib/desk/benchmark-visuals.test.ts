import { expect, it } from "vitest";
import { makeBenchmarkCurve, makeCoverageGrid } from "./benchmark-visuals";
import type { BenchmarkExportRow } from "./benchmark-readout";

const start = Date.UTC(2026, 11, 21, 18);
const row = (slot: number, changes: Partial<BenchmarkExportRow> = {}): BenchmarkExportRow => ({
  asset: "BTC",
  series: "KXBTC15M",
  ticker: "KXBTC15M-FIXTURE",
  quote_at: null,
  window_end: new Date(start + slot * 900_000).toISOString(),
  side: "YES",
  official_result: "YES",
  pnl_units: 4900,
  ask_units: 5000,
  fee_units: 100,
  skip_reason: null,
  ...changes,
});

it("preserves interior gaps and distinguishes cap, missing book, and provider skips", () => {
  const skip = { side: null, official_result: null, pnl_units: null };
  const grid = makeCoverageGrid(
    [
      row(0),
      row(2, { ...skip, skip_reason: "One contract exceeds $1 including estimated fees" }),
      row(3, { ...skip, skip_reason: "Two valid bid/ask pairs were not available" }),
      row(4, { ...skip, skip_reason: "Kalshi quote unavailable or cooling down" }),
      row(5, { official_result: null, pnl_units: null }),
    ],
    "BTC",
  );
  expect(grid?.ends).toHaveLength(24);
  expect(grid?.assets[0]?.states.slice(-6)).toEqual([
    "settled",
    "absent",
    "cap",
    "book",
    "unavailable",
    "waiting",
  ]);
});

it("does not infer a result from competing records or report non-quarter timestamps", () => {
  const grid = makeCoverageGrid(
    [row(0), row(0), row(1, { window_end: new Date(start + 900_001).toISOString() })],
    null,
  );
  expect(grid?.ends.at(-1)).toBe(start);
  expect(grid?.assets).toHaveLength(12);
  expect(grid?.assets.find((a) => a.asset === "BTC")?.states.at(-1)).toBe("incomplete");
  expect(makeCoverageGrid([row(0)], "ETH")).toBeNull();
});

it("reconciles cents exactly, groups same-close assets, and ignores waiting records", () => {
  const curve = makeBenchmarkCurve([
    row(1, { official_result: "NO", pnl_units: -5100 }),
    row(0),
    row(0, { asset: "ETH", series: "KXETH15M", fee_units: 220, pnl_units: 4780 }),
    row(2, { official_result: null, pnl_units: null }),
  ]);
  expect(curve).toEqual({
    status: "ok",
    count: 3,
    fees: 420,
    points: [
      { end: start, beforeFee: 10000, afterFee: 9680 },
      { end: start + 900_000, beforeFee: 5000, afterFee: 4580 },
    ],
  });
});

it("withholds a curve instead of guessing fees or double counting", () => {
  expect(makeBenchmarkCurve([row(0), row(1, { fee_units: null })])).toEqual({
    status: "unreconciled",
  });
  expect(makeBenchmarkCurve([row(0), row(0), row(1)])).toEqual({ status: "unreconciled" });
  expect(makeBenchmarkCurve([row(0)])).toEqual({ status: "insufficient" });
});
