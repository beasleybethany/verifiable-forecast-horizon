import { describe, expect, it } from "vitest";
import { classifyFeedHealth, isCriticalFeedFresh } from "./feed-health";

describe("critical feed freshness", () => {
  it("accepts fresh ages through the four-second boundary", () => {
    expect(isCriticalFeedFresh(0)).toBe(true);
    expect(isCriticalFeedFresh(3999)).toBe(true);
    expect(isCriticalFeedFresh(4000)).toBe(true);
  });

  it("rejects stale, future-dated, and invalid ages", () => {
    for (const age of [4001, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isCriticalFeedFresh(age)).toBe(false);
    }
  });
});

describe("feed health display classification", () => {
  it("labels a complete healthy feed set healthy", () => {
    expect(classifyFeedHealth({ healthy: true, feedsLive: 3, feedsTotal: 3 })).toEqual({ status: "healthy", label: "Healthy" });
  });

  it("labels partial live feeds degraded even when the minimum composite is usable", () => {
    expect(classifyFeedHealth({ healthy: true, feedsLive: 2, feedsTotal: 3 })).toEqual({ status: "degraded", label: "Degraded" });
  });

  it("labels feeds degraded when live sources do not meet the model's health gate", () => {
    expect(classifyFeedHealth({ healthy: false, feedsLive: 1, feedsTotal: 3 })).toEqual({ status: "degraded", label: "Degraded" });
  });

  it("labels absent or fully stale feeds unavailable", () => {
    expect(classifyFeedHealth(undefined)).toEqual({ status: "unavailable", label: "Unavailable" });
    expect(classifyFeedHealth({ healthy: false, feedsLive: 0, feedsTotal: 3 })).toEqual({ status: "unavailable", label: "Unavailable" });
  });

  it("labels malformed, negative, fractional, or impossible feed counts unavailable", () => {
    const invalid = [
      { healthy: true, feedsLive: Number.NaN, feedsTotal: 3 },
      { healthy: true, feedsLive: 2, feedsTotal: Number.POSITIVE_INFINITY },
      { healthy: true, feedsLive: -1, feedsTotal: 3 },
      { healthy: true, feedsLive: 1.5, feedsTotal: 3 },
      { healthy: true, feedsLive: 4, feedsTotal: 3 },
      { healthy: true, feedsLive: 1, feedsTotal: 0 },
    ];
    for (const input of invalid) {
      expect(classifyFeedHealth(input)).toEqual({ status: "unavailable", label: "Unavailable" });
    }
  });
});
