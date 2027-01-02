import { describe, expect, it } from "vitest";
import {
  addSimulatedSample,
  emptySimulatedLog,
  evaluateSimulatedSample,
  MAX_SIMULATED_SAMPLES,
  readSimulatedLog,
  summarizeSimulatedLog,
  type SimulatedSampleInput,
  type SimulatedLog,
} from "./simulated-calibration";

const base: SimulatedSampleInput = {
  quantity: "100",
  entryPrice: "0.50",
  feeType: "taker_7pct",
  accountType: "direct",
  priceGrid: "whole_cent",
  fractional: false,
  outcome: "win",
};
function add(log: SimulatedLog, input: SimulatedSampleInput) {
  const result = addSimulatedSample(log, input);
  if (!result.ok) throw Error(result.errors.join(" "));
  return result.log;
}
describe("simulated education log", () => {
  it("reports NOT AVAILABLE quantities for empty evidence", () => {
    expect(summarizeSimulatedLog(emptySimulatedLog())).toEqual({
      count: 0,
      wins: 0,
      losses: 0,
      sampleWinRate: null,
      contractWinRate: null,
      weightedPriceImplied: null,
      weightedBreakEven: null,
    });
  });
  it("uses Module 1 exact modeled cost rather than cent-price odds", () => {
    const got = evaluateSimulatedSample(base);
    expect(got).toMatchObject({
      ok: true,
      totalCost: "51.750000",
      fee: "1.750000",
      breakEvenPercent: "51.7500",
      payout: "100.000000",
    });
    const log = add(emptySimulatedLog(), base);
    expect(summarizeSimulatedLog(log)).toMatchObject({
      count: 1,
      wins: 1,
      losses: 0,
      sampleWinRate: "100.00%",
      contractWinRate: "100.00%",
      weightedBreakEven: "51.75%",
    });
  });
  it("uses payout/quantity weights for unequal sample sizes and exact cost denominator", () => {
    let log = add(emptySimulatedLog(), base);
    log = add(log, {
      ...base,
      quantity: "10",
      entryPrice: "0.90",
      feeType: "maker_0pct",
      outcome: "loss",
    });
    expect(summarizeSimulatedLog(log)).toEqual({
      count: 2,
      wins: 1,
      losses: 1,
      sampleWinRate: "50.00%",
      contractWinRate: "90.9091%",
      weightedPriceImplied: "53.6364%",
      weightedBreakEven: "55.2273%",
    });
  });
  it("does not interpret valid fractional quantities as one full contract", () => {
    const log = add(emptySimulatedLog(), {
      ...base,
      quantity: "0.01",
      entryPrice: "0.01",
      feeType: "maker_0pct",
      fractional: true,
    });
    expect(summarizeSimulatedLog(log)).toMatchObject({
      contractWinRate: "100.00%",
      weightedBreakEven: "1.00%",
    });
  });
  it.each([
    { quantity: "0" },
    { entryPrice: "1.01" },
    { quantity: "0.5" },
    { outcome: "" },
    { feeType: "fake" },
    { fractional: "true" },
    { extra: "not stored" },
  ])("rejects malformed sample without writing: %j", (changes) => {
    const log = emptySimulatedLog();
    expect(addSimulatedSample(log, { ...base, ...changes }).ok).toBe(false);
    expect(log.samples).toEqual([]);
  });
  it("round-trips versioned data with no saved costs or account balances", () => {
    const log = add(emptySimulatedLog(), base);
    const raw = JSON.stringify(log);
    expect(readSimulatedLog(raw)).toEqual({ ok: true, log });
    expect(raw).not.toMatch(/totalCost|bankroll|riskPercent|accountId|marketTicker/);
  });
  it.each([
    "bad JSON",
    "null",
    '{"version":2,"samples":[]}',
    '{"version":1,"samples":[],"extra":1}',
    JSON.stringify({
      version: 1,
      samples: [
        { id: 1, ...base },
        { id: 1, ...base },
      ],
    }),
    JSON.stringify({ version: 1, samples: [{ id: 1, ...base, entryPrice: "0" }] }),
    JSON.stringify({ version: 1, samples: [{ id: 1, ...base, totalCost: "0" }] }),
  ])("fails closed on damaged or unknown stored log", (raw) => {
    expect(readSimulatedLog(raw).ok).toBe(false);
  });
  it("bounds stored rows and refuses additional entries without dropping history", () => {
    const log: SimulatedLog = {
      version: 1,
      samples: Array.from({ length: MAX_SIMULATED_SAMPLES }, (_, i) => ({ id: i + 1, ...base })),
    };
    expect(readSimulatedLog(JSON.stringify(log)).ok).toBe(true);
    expect(
      readSimulatedLog(
        JSON.stringify({
          ...log,
          samples: [...log.samples, { ...base, id: MAX_SIMULATED_SAMPLES + 1 }],
        }),
      ).ok,
    ).toBe(false);
    expect(addSimulatedSample(log, base).ok).toBe(false);
    expect(log.samples).toHaveLength(MAX_SIMULATED_SAMPLES);
    expect(readSimulatedLog("x".repeat(100_001)).ok).toBe(false);
  });
});
