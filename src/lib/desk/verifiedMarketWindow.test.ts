import { describe, expect, it } from "vitest";
import { verifyMarketWindow, type MarketWindow } from "./verifiedMarketWindow";

const now = 1_800_000_000_000;
const valid: MarketWindow = {
  ticker: "TEST",
  assetClass: "crypto",
  opensAtMs: now - 600_000,
  closesAtMs: now + 300_000,
  observedAtMs: now,
  status: "active",
  settlementRulesVerified: true,
  settlementSourceVerified: true,
  referenceFeedVerified: true,
  referenceObservedAtMs: now,
};

describe("verified market window", () => {
  it.each(["crypto", "commodity"] as const)("accepts verified %s", (assetClass) => {
    expect(verifyMarketWindow({ ...valid, assetClass }, now, 4000)).toEqual({
      eligible: true,
      remainingSeconds: 300,
    });
  });

  const invalid: [Partial<MarketWindow>, string][] = [
    [{ ticker: "" }, "INVALID_MARKET"],
    [{ opensAtMs: NaN }, "INVALID_TIMESTAMPS"],
    [{ closesAtMs: now + 301_000 }, "NOT_15_MINUTE_WINDOW"],
    [{ status: "closed" }, "MARKET_NOT_ACTIVE"],
    [{ observedAtMs: now - 4001 }, "STALE_MARKET"],
    [{ observedAtMs: now + 1 }, "STALE_MARKET"],
    [{ settlementRulesVerified: false }, "UNVERIFIED_SETTLEMENT"],
    [{ settlementSourceVerified: false }, "UNVERIFIED_SETTLEMENT"],
    [{ referenceFeedVerified: false }, "UNVERIFIED_OR_STALE_REFERENCE"],
    [{ referenceObservedAtMs: now - 4001 }, "UNVERIFIED_OR_STALE_REFERENCE"],
    [{ referenceObservedAtMs: now + 1 }, "UNVERIFIED_OR_STALE_REFERENCE"],
  ];
  it.each(invalid)("rejects %j", (patch, reason) => {
    expect(verifyMarketWindow({ ...valid, ...patch }, now, 4000)).toEqual({
      eligible: false,
      signal: "NO SIGNAL",
      reason,
    });
  });

  it.each([180, 330, 179, 331])("checks decision boundary %i", (seconds) => {
    const closesAtMs = now + seconds * 1000;
    expect(verifyMarketWindow({
      ...valid,
      closesAtMs,
      opensAtMs: closesAtMs - 900_000,
    }, now, 4000).eligible).toBe(seconds >= 180 && seconds <= 330);
  });
});
