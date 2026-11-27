import { describe, expect, it } from "vitest";
import { settledSignalOutcomes } from "./accuracy";

function row(overrides: Partial<Parameters<typeof settledSignalOutcomes>[0][number]> = {}) {
  return {
    kind: "prediction",
    missed: false,
    settled_at: "2026-11-27T18:00:00.000Z",
    signal: "ENTER YES",
    side: "YES",
    official_result: "YES",
    ...overrides,
  };
}

describe("settled production signal eligibility", () => {
  it("counts only complete, officially settled prediction ENTER positions", () => {
    expect(settledSignalOutcomes([
      row(),
      row({ signal: "ENTER NO", side: "NO", official_result: "YES" }),
      row({ kind: "paper" }),
      row({ missed: true }),
      row({ settled_at: null }),
      row({ official_result: "PENDING" }),
      row({ signal: "NO SIGNAL" }),
      row({ signal: "ENTER NO", side: "YES" }),
      row({ side: null }),
    ])).toEqual([true, false]);
  });

  it("keeps asset A and asset B samples independent and newest-first", () => {
    const assetA = [row({ official_result: "NO" }), row({ official_result: "YES" })];
    const assetB = [row({ signal: "ENTER NO", side: "NO", official_result: "NO" })];
    expect(settledSignalOutcomes(assetA)).toEqual([false, true]);
    expect(settledSignalOutcomes(assetB)).toEqual([true]);
  });

  it("returns no accuracy samples when no eligible settled positions exist", () => {
    expect(settledSignalOutcomes([row({ missed: true }), row({ settled_at: null })])).toEqual([]);
  });
});
