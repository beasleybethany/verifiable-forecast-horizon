import { describe, expect, it } from "vitest";
import { FEE_AUDIT_MAX_AGE_MS, readFeeAudit } from "./fee-audit";

const now = Date.parse("2026-11-27T12:00:00Z");
const row = {
  ok: true,
  started_at: new Date(now - 1_000).toISOString(),
  finished_at: new Date(now - 500).toISOString(),
  steps: { durationMs: 500, result: { fees: { BTC: true, ETH: false }, failing: [] } },
};
describe("persisted fee audit", () => {
  it("reads the exact worker stage result envelope", () => {
    expect(readFeeAudit(row, now)).toEqual({ fees: { BTC: true, ETH: false }, expiresAt: now - 1_000 + FEE_AUDIT_MAX_AGE_MS });
  });
  it.each([
    null,
    { ...row, ok: false },
    { ...row, ok: null, finished_at: null },
    { ...row, started_at: new Date(now - FEE_AUDIT_MAX_AGE_MS).toISOString() },
    { ...row, finished_at: new Date(now + 1).toISOString() },
    { ...row, started_at: "invalid" },
    { ...row, steps: { fees: { BTC: true } } },
    { ...row, steps: { result: { fees: { BTC: true } } } },
  ])("withholds fee verification for invalid or stale audit %#", (bad) => {
    expect(readFeeAudit(bad, now)).toEqual({ fees: {}, expiresAt: null });
  });
  it("does not treat string flags or contradictory failed checks as verified", () => {
    expect(readFeeAudit({ ...row, steps: { result: { fees: { BTC: true, ETH: "true", SOL: true }, failing: ["fee_schedule:BTC"] } } }, now).fees)
      .toEqual({ BTC: false, ETH: false, SOL: true });
  });
});
