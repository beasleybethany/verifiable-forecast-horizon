import { describe, expect, it } from "vitest";
import {
  canPlaceLiveOrders,
  canUseDemoReadPaths,
  demoCollidesWithProduction,
  getTradingEnvSnapshot,
  isLiveTradingArmed,
  resolveDemoCredentialStatus,
  resolveLiveCredentialStatus,
} from "./trading-env";

const empty: NodeJS.ProcessEnv = {};

describe("trading-env", () => {
  it("defaults to research with no credentials", () => {
    const snap = getTradingEnvSnapshot(empty);
    expect(snap.mode).toBe("research");
    expect(snap.researchOnly).toBe(true);
    expect(snap.paperAvailable).toBe(true);
    expect(snap.demo.status).toBe("not_configured");
    expect(snap.live.status).toBe("not_configured");
    expect(snap.live.armed).toBe(false);
    expect(snap.demo.orderPathEnabled).toBe(false);
    expect(snap.live.orderPathEnabled).toBe(false);
    expect(canPlaceLiveOrders(empty)).toBe(false);
  });

  it("rejects demo credentials that match primary production aliases", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_DEMO_API_KEY_ID: "same-id",
      KALSHI_DEMO_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
      KALSHI_API_KEY_ID: "same-id",
      KALSHI_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
    };
    expect(resolveDemoCredentialStatus(env)).toBe("rejected_same_as_production");
    expect(canUseDemoReadPaths(env)).toBe(false);
  });

  it("rejects demo credentials that match LIVE-only aliases even when primary prod differs", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_DEMO_API_KEY_ID: "live-only-id",
      KALSHI_DEMO_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nlive-pem\n-----END PRIVATE KEY-----",
      KALSHI_API_KEY_ID: "other-prod-id",
      KALSHI_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nother-prod\n-----END PRIVATE KEY-----",
      KALSHI_LIVE_API_KEY_ID: "live-only-id",
      KALSHI_LIVE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nlive-pem\n-----END PRIVATE KEY-----",
    };
    expect(
      demoCollidesWithProduction(
        env["KALSHI_DEMO_API_KEY_ID"]!,
        env["KALSHI_DEMO_PRIVATE_KEY"]!,
        env,
      ),
    ).toBe(true);
    expect(resolveDemoCredentialStatus(env)).toBe("rejected_same_as_production");
    expect(canUseDemoReadPaths(env)).toBe(false);
  });

  it("accepts isolated demo credentials", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_DEMO_API_KEY_ID: "demo-id",
      KALSHI_DEMO_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\ndemo\n-----END PRIVATE KEY-----",
      KALSHI_API_KEY_ID: "prod-id",
      KALSHI_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nprod\n-----END PRIVATE KEY-----",
      KALSHI_LIVE_API_KEY_ID: "live-id",
      KALSHI_LIVE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nlive\n-----END PRIVATE KEY-----",
    };
    expect(resolveDemoCredentialStatus(env)).toBe("configured");
    expect(canUseDemoReadPaths(env)).toBe(true);
  });

  it("does not arm live trading unless LIVE_TRADING_ARMED is true", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_LIVE_API_KEY_ID: "live-id",
      KALSHI_LIVE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nlive\n-----END PRIVATE KEY-----",
    };
    expect(resolveLiveCredentialStatus(env)).toBe("configured");
    expect(isLiveTradingArmed(env)).toBe(false);
    expect(isLiveTradingArmed({ ...env, LIVE_TRADING_ARMED: "true" })).toBe(true);
    expect(canPlaceLiveOrders({ ...env, LIVE_TRADING_ARMED: "true" })).toBe(false);
  });
});
