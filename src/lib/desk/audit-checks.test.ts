import { describe, expect, it } from "vitest";
import { checkpointCoverage } from "./audit-checks";

describe("checkpoint coverage audit", () => {
  it("fails closed when no checkpoint rows exist", () => {
    expect(checkpointCoverage(0, 0)).toMatchObject({ ok: false, insufficient: true, total: 0, minimum: 8 });
  });

  it("fails closed below the minimum evidence count", () => {
    expect(checkpointCoverage(0, 7).ok).toBe(false);
  });

  it("passes only when sufficient evidence is present and missed share is within 25%", () => {
    expect(checkpointCoverage(2, 8).ok).toBe(true);
    expect(checkpointCoverage(3, 8).ok).toBe(false);
  });

  it("normalizes invalid counts without producing a false pass", () => {
    expect(checkpointCoverage(-1, -5)).toMatchObject({ ok: false, insufficient: true, missed: 0, total: 0 });
  });

  it("clamps invalid miss-rate thresholds to a safe range", () => {
    expect(checkpointCoverage(1, 8, 8, Number.NaN).ok).toBe(true);
    expect(checkpointCoverage(1, 8, 8, 2).ok).toBe(true);
    expect(checkpointCoverage(1, 8, 8, -1).ok).toBe(false);
  });
});
