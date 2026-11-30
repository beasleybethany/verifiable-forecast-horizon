import { describe, expect, it, vi } from "vitest";
import { createOwnerDemoCheck } from "./owner-demo.server";
const owner = "11111111-2222-4333-8444-555555555555";
const other = "22222222-2222-4333-8444-555555555555";
describe("owner-only demo connection check", () => {
  it("rejects missing, malformed, non-owner and anonymous identity before calling Kalshi", async () => {
    const read = vi.fn();
    const check = createOwnerDemoCheck(read);
    for (const [id, configured, anonymous] of [[null, owner, false], [other, owner, false], [owner, undefined, false], [owner, owner, true]]) {
      await expect(check(id, configured, anonymous)).rejects.toThrow("Owner access required");
    }
    expect(read).not.toHaveBeenCalled();
  });
  it("reports status only and does not expose the balance or credentials", async () => {
    const read = vi.fn().mockResolvedValue({ status: "available", balanceCents: 12345, portfolioValueCents: 900, updatedTimestamp: 1700000000 });
    const check = createOwnerDemoCheck(read, () => 1000);
    expect(await check(owner, owner, false)).toEqual({ status: "available" });
    expect(await check(owner, owner, false)).toEqual({ status: "rate_limited" });
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("fails closed and permits a later manual retry", async () => {
    let now = 1000;
    const read = vi.fn().mockRejectedValueOnce(new Error("fixture private detail")).mockResolvedValueOnce({ status: "not_configured" });
    const check = createOwnerDemoCheck(read, () => now);
    expect(await check(owner, owner, false)).toEqual({ status: "unavailable" });
    now += 60_000;
    expect(await check(owner, owner, false)).toEqual({ status: "not_configured" });
  });
});
