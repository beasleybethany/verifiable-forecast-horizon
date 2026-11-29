import { describe, expect, it } from "vitest";
import { displayProbability, probabilityLabel } from "./observatory-display";

describe("observatory probability presentation", () => {
  it("preserves real probabilities including boundary values", () => {
    expect(displayProbability(0, true)).toBe(0);
    expect(displayProbability(1, true)).toBe(1);
    expect(probabilityLabel(displayProbability(0.725, true))).toBe("72.5%");
  });
  it("never draws a probability for stale or missing evidence", () => {
    expect(displayProbability(0.9, false)).toBeNull();
    expect(displayProbability(null, true)).toBeNull();
    expect(probabilityLabel(null)).toBe("—");
  });
  it("rejects impossible probabilities rather than clipping", () => {
    for (const p of [NaN, Infinity, -0.001, 1.001]) expect(displayProbability(p, true)).toBeNull();
  });
});
