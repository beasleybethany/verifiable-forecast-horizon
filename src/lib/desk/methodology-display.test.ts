import { describe, expect, it } from "vitest";
import { methodologyGateRows, METHODOLOGY_REVISION } from "./methodology-display";
import { DEFAULT_CONFIG, CRITICAL_FEED_MAX_AGE_SEC, MAX_MARKET_QUOTE_AGE_MS, LIVE_ACCURACY } from "./forecast";
import { MAX_FEED_DISAGREEMENT_PCT } from "./feed-health";
import { MODEL_CONFIG } from "./model";

describe("methodology gate documentation", () => {
  it("reports exact configured paper entry, quote and feed limits", () => {
    const rows = new Map<string,string>(methodologyGateRows().map(row => [row.label,row.value]));
    expect(DEFAULT_CONFIG.targetMinSec).toBe(180);
    expect(DEFAULT_CONFIG.targetMaxSec).toBe(330);
    expect(rows.get("Paper-entry window")).toBe("3:00–5:30 remaining, inclusive");
    expect(rows.get("Minimum net edge")).toBe(`${(DEFAULT_CONFIG.minEdge * 100).toFixed(1)} percentage points`);
    expect(rows.get("Kalshi quote age")).toBe(`At most ${MAX_MARKET_QUOTE_AGE_MS / 1000}s`);
    expect(rows.get("Required exchange-event age")).toContain(`${CRITICAL_FEED_MAX_AGE_SEC}s`);
    expect(rows.get("Venue price disagreement")).toBe(`Below ${MAX_FEED_DISAGREEMENT_PCT}%`);
  });
  it("keeps validation and rolling accuracy requirements distinct", () => {
    const rows = new Map<string,string>(methodologyGateRows().map(row => [row.label,row.value]));
    expect(rows.get("Walk-forward history minimum")).toContain(`${MODEL_CONFIG.minSamples} eligible samples across at least ${MODEL_CONFIG.minWindows} windows`);
    expect(rows.get("Minimum Brier improvement")).toContain(MODEL_CONFIG.minBrierImprovement.toFixed(3));
    expect(rows.get("Rolling accuracy safeguard")).toContain(`${LIVE_ACCURACY.minSamples} checks`);
    expect(METHODOLOGY_REVISION.version).toMatch(/^\d+\.\d+$/);
  });
});
