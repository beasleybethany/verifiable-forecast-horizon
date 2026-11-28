import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "./forecast";
import { researchRulesLabel } from "./research-rules-label";

describe("public research rules copy", () => {
  it("matches the current canonical research thresholds", () => {
    expect(researchRulesLabel(DEFAULT_CONFIG)).toBe("Minimum net edge: 6.5 percentage points. Target window: 3:00–5:30 remaining.");
  });
  it("formats a supplied configuration rather than retaining stale constants", () => {
    expect(researchRulesLabel({ minEdge: 0.05, targetMinSec: 60, targetMaxSec: 125 })).toBe("Minimum net edge: 5 percentage points. Target window: 1:00–2:05 remaining.");
  });
});
