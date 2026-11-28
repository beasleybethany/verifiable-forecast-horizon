import { describe, expect, it } from "vitest";
import { ACCESSIBLE_PRESET, DEFAULT_PREFERENCES, isResearchQuietTime, parseResearchPreferences } from "./research-preferences";

describe("local research accessibility preferences", () => {
  it("does not opt visitors into audio and handles malformed storage", () => {
    expect(parseResearchPreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parseResearchPreferences("{")).toEqual(DEFAULT_PREFERENCES);
    expect(parseResearchPreferences('{"spoken":"true","density":"invalid"}')).toEqual(DEFAULT_PREFERENCES);
  });
  it("round trips the requested preset and supports lower information density", () => {
    expect(parseResearchPreferences(JSON.stringify(ACCESSIBLE_PRESET))).toEqual(ACCESSIBLE_PRESET);
    expect(parseResearchPreferences('{"density":"minimal"}').density).toBe("minimal");
    expect(parseResearchPreferences('{"density":"balanced"}').density).toBe("balanced");
  });
  it("suppresses automatic audio and notifications from 10 PM through 7 AM Central", () => {
    expect(isResearchQuietTime(Date.parse("2026-11-28T03:59:00Z"))).toBe(false);
    expect(isResearchQuietTime(Date.parse("2026-11-28T04:00:00Z"))).toBe(true);
    expect(isResearchQuietTime(Date.parse("2026-11-28T12:59:00Z"))).toBe(true);
    expect(isResearchQuietTime(Date.parse("2026-11-28T13:00:00Z"))).toBe(false);
    expect(isResearchQuietTime(Date.parse("2026-07-01T03:00:00Z"))).toBe(true);
    expect(isResearchQuietTime(NaN)).toBe(true);
  });
});
