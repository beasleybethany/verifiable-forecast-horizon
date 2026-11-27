import { describe, expect, it } from "vitest";
import { classifyFeedHealth } from "./feed-health";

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
});
