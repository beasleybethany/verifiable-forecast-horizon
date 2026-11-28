import { afterEach, describe, expect, it, vi } from "vitest";
import { createLeaseMonitor } from "./lease-monitor";

afterEach(() => vi.useRealTimers());
describe("worker lease monitor", () => {
  it("renews periodically and stops after cleanup", async () => {
    vi.useFakeTimers();
    const renew = vi.fn(async () => true);
    const monitor = createLeaseMonitor(renew, 60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(renew).toHaveBeenCalledTimes(1);
    await expect(monitor.assertOwned()).resolves.toBeUndefined();
    await monitor.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(renew).toHaveBeenCalledTimes(1);
  });
  it.each([false, "throw"])("stops permanently on failed renewal %s", async (result) => {
    vi.useFakeTimers();
    const renew = vi.fn(async () => {
      if (result === "throw") throw new Error("private DB error");
      return false;
    });
    const monitor = createLeaseMonitor(renew, 60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(monitor.assertOwned()).rejects.toThrow(/^Worker lease renewal failed; stopping invocation$/);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(renew).toHaveBeenCalledTimes(1);
    await monitor.stop();
  });
  it("does not overlap renewals or start a stage before a pending renewal finishes", async () => {
    vi.useFakeTimers();
    let complete!: (ok: boolean) => void;
    const renew = vi.fn(() => new Promise<boolean>((resolve) => { complete = resolve; }));
    const monitor = createLeaseMonitor(renew, 60_000);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(renew).toHaveBeenCalledTimes(1);
    const owned = monitor.assertOwned();
    const check = expect(owned).rejects.toThrow("Worker lease renewal failed");
    complete(false);
    await check;
    await monitor.stop();
  });
});
