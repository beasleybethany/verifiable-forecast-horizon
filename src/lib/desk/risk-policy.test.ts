import { describe, expect, it } from "vitest";
import {
  RISK_POLICY,
  defaultProtectionLevels,
  entryRiskError,
  protectionMeta,
  realizedPnlCents,
  trailingStopCents,
} from "./risk-policy";

describe("risk policy", () => {
  it("derives conservative defaults and a hard stop", () => {
    expect(defaultProtectionLevels(50)).toEqual({ stopLossCents: 35, takeProfitCents: 75 });
    expect(protectionMeta(50)).toMatchObject({ hardStopCents: 20, highWaterCents: 50, trailingStopBps: 2000 });
  });

  it("activates trailing protection only after a new high", () => {
    expect(trailingStopCents(50, 50)).toBeNull();
    expect(trailingStopCents(80, 50)).toBe(64);
  });

  it("rejects oversized, wide, or over-risk entries", () => {
    expect(entryRiskError({ count: RISK_POLICY.maxContractsPerOrder + 1, entryPriceCents: 50, openPositions: 0, realizedDailyPnlCents: 0 })).toMatch(/between/);
    expect(entryRiskError({ count: 10, entryPriceCents: 50, stopLossCents: 20, spreadCents: 11, askCents: 50, openPositions: 0, realizedDailyPnlCents: 0 })).toMatch(/spread/);
    expect(entryRiskError({ count: 10, entryPriceCents: 50, stopLossCents: 40, openPositions: 0, realizedDailyPnlCents: 0 })).toMatch(/risk/);
    expect(entryRiskError({ count: 1, entryPriceCents: 50, openPositions: 0, realizedDailyPnlCents: -5000 })).toMatch(/Daily loss/);
  });

  it("records signed realized P&L in cents", () => {
    expect(realizedPnlCents(50, 65, 2)).toBe(30);
    expect(realizedPnlCents(50, 35, 2)).toBe(-30);
  });
});
