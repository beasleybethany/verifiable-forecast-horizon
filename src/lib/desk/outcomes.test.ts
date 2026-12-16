import { describe, expect, it } from "vitest";
import { MIN_NET_EDGE } from "./forecast";
import { classifyOutcome, realizedPaperPnl, recordedSlippageAllowance, type ClassifiableRow } from "./outcomes";

const base: ClassifiableRow = {
  id: "row-1", missed: false, signal: "NO SIGNAL", direction: "UP", side: null,
  would_side: "YES", would_edge: MIN_NET_EDGE - 0.005,
};

describe("research-only realized paper outcomes", () => {
  it("deducts both fees and the recorded slippage allowance from wins and losses", () => {
    expect(realizedPaperPnl({ side: "YES", result: "YES", entryPrice: 0.55, fees: 0.02, slippageAllowance: 0.01 })).toBeCloseTo(0.42);
    expect(realizedPaperPnl({ side: "YES", result: "NO", entryPrice: 0.55, fees: 0.02, slippageAllowance: 0.01 })).toBeCloseTo(-0.58);
  });
  it("keeps legacy rows unchanged and fails closed on malformed cost evidence", () => {
    expect(recordedSlippageAllowance(null)).toBe(0);
    expect(recordedSlippageAllowance({ feeSource: "verified schedule" })).toBe(0);
    expect(recordedSlippageAllowance({ slippageAllowance: 0.01 })).toBe(0.01);
    expect(recordedSlippageAllowance({ slippageAllowance: Number.NaN })).toBeNull();
    expect(realizedPaperPnl({ side: "YES", result: "YES", entryPrice: 0.55, fees: 0.02, slippageAllowance: null })).toBeNull();
  });
  it("does not classify sub-minimum edge as a missed opportunity", () => {
    expect(classifyOutcome(base, "YES", "UP", [base])).toBe("Correct UP");
    expect(classifyOutcome({ ...base, would_edge: MIN_NET_EDGE }, "YES", "UP", [base])).toBe("Missed Opportunity");
  });
});
