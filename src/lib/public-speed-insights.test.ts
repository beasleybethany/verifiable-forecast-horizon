import { describe, expect, it } from "vitest";
import { isPublicSpeedInsightsPage, sanitizePublicSpeedInsight } from "./public-speed-insights";

const origin = "https://verifiable-forecast-horizon-five.vercel.app";

describe("public Speed Insights", () => {
  it("sends only the canonical path and strips query, fragment and untrusted route label", () => {
    const event = { type: "vital", url: origin + "/desk/track-record?asset=BTC#secret", route: "private?value=xx" };
    expect(sanitizePublicSpeedInsight(event, origin, "/desk/track-record")).toEqual({
      type: "vital",
      url: origin + "/desk/track-record",
      route: "/desk/track-record",
    });
  });

  it.each([
    "/desk/owner-administration", "/desk/settings", "/desk/ai-research-assistant",
    "/desk/system-health", "/desk/alerts-notifications", "/desk/paper-trading-ev",
    "/api/worker", "/desk/markets/private", "/desk/unknown",
  ])("drops %s even if the SDK script was loaded on a public page first", (path) => {
    expect(isPublicSpeedInsightsPage(origin, path)).toBe(false);
    expect(sanitizePublicSpeedInsight({ url: origin + path }, origin, "/")).toBeNull();
    expect(sanitizePublicSpeedInsight({ url: origin + "/" }, origin, path)).toBeNull();
  });

  it.each(["http://localhost:3000", "https://preview.vercel.app", origin + ".example.com"])(
    "rejects nonproduction origins: %s",
    (other) => {
      expect(isPublicSpeedInsightsPage(other, "/")).toBe(false);
      expect(sanitizePublicSpeedInsight({ url: other + "/" }, origin, "/")).toBeNull();
    },
  );

  it("drops malformed, relative and credentialed URLs", () => {
    for (const url of ["/", "garbage", origin.replace("https://", "https://user:pass@") + "/"]) {
      expect(sanitizePublicSpeedInsight({ url }, origin, "/")).toBeNull();
    }
  });
});
