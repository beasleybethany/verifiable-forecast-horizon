import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, EXPERT_PREFERENCES, parsePreferences, isQuietTime, researchSummary } from "./experience-preferences";

describe("research experience preferences", () => {
  it("defaults to silent, balanced, quiet-aware presentation", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(DEFAULT_PREFERENCES.sound).toBe(false);
    expect(DEFAULT_PREFERENCES.spoken).toBe(false);
  });
  it("round trips the opt-in expert preset and rejects malformed values", () => {
    expect(parsePreferences(JSON.stringify(EXPERT_PREFERENCES))).toEqual(EXPERT_PREFERENCES);
    expect(parsePreferences("invalid")).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{"sound":"true","density":"unknown","spoken":1}')).toEqual(DEFAULT_PREFERENCES);
  });
  it("restores appearance while falling back to the dark Night Desk for older settings", () => {
    expect(parsePreferences('{"theme":"night"}').theme).toBe("night");
    expect(parsePreferences('{"theme":"system"}').theme).toBe("system");
    expect(parsePreferences('{"theme":"paper"}').theme).toBe("paper");
    expect(parsePreferences('{"theme":"invalid"}').theme).toBe("night");
    expect(parsePreferences('{"density":"minimal"}').theme).toBe("night");
  });
  it("uses Central Time and midnight-spanning quiet hours including DST", () => {
    expect(isQuietTime(Date.parse("2026-11-29T04:00:00Z"))).toBe(true);
    expect(isQuietTime(Date.parse("2026-11-29T12:59:59Z"))).toBe(true);
    expect(isQuietTime(Date.parse("2026-11-29T13:00:00Z"))).toBe(false);
    expect(isQuietTime(Date.parse("2026-07-01T03:00:00Z"))).toBe(true);
    expect(isQuietTime(NaN)).toBe(true);
  });
  it("does not invent probabilities or imply validated performance in speech", () => {
    expect(researchSummary("BTC", null, false)).toContain("unavailable");
    expect(researchSummary("BTC", NaN, true)).toContain("unavailable");
    expect(researchSummary("BTC", 1.1, true)).toContain("unavailable");
    expect(researchSummary("BTC", 0.72, false)).toContain("not validated");
    expect(researchSummary("BTC", 0.72, true)).toContain("72");
    expect(researchSummary("BTC", 0.72, true)).toContain("research only");
  });
});
