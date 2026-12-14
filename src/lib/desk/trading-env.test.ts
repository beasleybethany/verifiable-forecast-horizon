import { describe, expect, it } from "vitest";
import {
  canPlaceDemoOrders,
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
    expect(canPlaceDemoOrders(empty)).toBe(false);
    expect(canPlaceLiveOrders(empty)).toBe(false);
  });

  it("rejects demo credentials that match either production alias", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_DEMO_API_KEY_ID: "live-only-id",
      KALSHI_DEMO_PRIVATE_KEY: "demo-live-pem-fixture",
      KALSHI_LIVE_API_KEY_ID: "live-only-id",
      KALSHI_LIVE_PRIVATE_KEY: "demo-live-pem-fixture",
    };
    const demoKeyId = env["KALSHI_DEMO_API_KEY_ID"];
    const demoPrivateKey = env["KALSHI_DEMO_PRIVATE_KEY"];
    if (!demoKeyId || !demoPrivateKey) throw new Error("Missing demo test credentials");
    expect(demoCollidesWithProduction(demoKeyId, demoPrivateKey, env)).toBe(true);
    expect(resolveDemoCredentialStatus(env)).toBe("rejected_same_as_production");
    expect(canUseDemoReadPaths(env)).toBe(false);
    expect(canPlaceDemoOrders(env)).toBe(false);
  });

  it("allows isolated demo reads but never demo orders", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_DEMO_API_KEY_ID: "demo-id",
      KALSHI_DEMO_PRIVATE_KEY: "demo-key-fixture",
      KALSHI_LIVE_API_KEY_ID: "live-id",
      KALSHI_LIVE_PRIVATE_KEY: "live-key-fixture",
    };
    expect(resolveDemoCredentialStatus(env)).toBe("configured");
    expect(canUseDemoReadPaths(env)).toBe(true);
    expect(canPlaceDemoOrders(env)).toBe(false);
    expect(getTradingEnvSnapshot(env).demo.orderPathEnabled).toBe(false);
    expect(getTradingEnvSnapshot(env).researchOnly).toBe(true);
  });

  it("keeps live trading disabled even when credentials and the arm flag are present", () => {
    const env: NodeJS.ProcessEnv = {
      KALSHI_LIVE_API_KEY_ID: "live-id",
      KALSHI_LIVE_PRIVATE_KEY: "live-key-fixture",
    };
    expect(resolveLiveCredentialStatus(env)).toBe("configured");
    expect(isLiveTradingArmed(env)).toBe(false);
    expect(canPlaceLiveOrders(env)).toBe(false);
    const armed = { ...env, LIVE_TRADING_ARMED: "true" };
    expect(isLiveTradingArmed(armed)).toBe(false);
    expect(canPlaceLiveOrders(armed)).toBe(false);
    expect(getTradingEnvSnapshot(armed).live.armed).toBe(false);
    expect(getTradingEnvSnapshot(armed).live.orderPathEnabled).toBe(false);
    expect(getTradingEnvSnapshot(armed).notes).toContain("Live execution is disabled by the research-only build; LIVE_TRADING_ARMED cannot enable orders.");
  });
});
