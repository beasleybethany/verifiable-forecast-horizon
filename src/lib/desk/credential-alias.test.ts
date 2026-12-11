import { describe, expect, it } from "vitest";
import { resolveProductionCredentials, resolveLiveCredentialStatus, resolveDemoCredentialStatus, canPlaceLiveOrders } from "./trading-env";

describe("production credential aliases", () => {
  const legacy = { KALSHI_API_KEY_ID: "legacy", KALSHI_PRIVATE_KEY: "legacy-pem" };
  const primary = { KALSHI_LIVE_API_KEY_ID: "primary", KALSHI_LIVE_PRIVATE_KEY: "primary-pem" };
  it("accepts the complete fallback pair", () => {
    expect(resolveProductionCredentials(legacy)).toEqual({ keyId: "legacy", pem: "legacy-pem" });
    expect(resolveLiveCredentialStatus(legacy)).toBe("configured");
  });
  it("prefers a complete primary pair", () => {
    expect(resolveProductionCredentials({ ...legacy, ...primary })).toEqual({ keyId: "primary", pem: "primary-pem" });
  });
  it("does not mix incomplete pairs", () => {
    expect(resolveProductionCredentials({ KALSHI_LIVE_API_KEY_ID: "primary", KALSHI_PRIVATE_KEY: "legacy-pem" })).toBeNull();
  });
  it("falls back as a complete pair", () => {
    expect(resolveProductionCredentials({ ...legacy, KALSHI_LIVE_API_KEY_ID: "primary" })).toEqual({ keyId: "legacy", pem: "legacy-pem" });
  });
  it("rejects demo collisions with either production alias", () => {
    expect(resolveDemoCredentialStatus({ ...legacy, ...primary, KALSHI_DEMO_API_KEY_ID: "legacy", KALSHI_DEMO_PRIVATE_KEY: "demo" })).toBe("rejected_same_as_production");
    expect(resolveDemoCredentialStatus({ ...legacy, ...primary, KALSHI_DEMO_API_KEY_ID: "demo", KALSHI_DEMO_PRIVATE_KEY: "legacy-pem" })).toBe("rejected_same_as_production");
  });
  it("never uses demo credentials for production or enables live orders", () => {
    expect(resolveProductionCredentials({ KALSHI_DEMO_API_KEY_ID: "demo", KALSHI_DEMO_PRIVATE_KEY: "demo-pem" })).toBeNull();
    expect(canPlaceLiveOrders({ ...legacy, LIVE_TRADING_ARMED: "true" })).toBe(false);
  });
});
