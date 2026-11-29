import { describe, expect, it, vi } from "vitest";
import { isDeferredCoinbaseSkip, runIngestionJobs, CB_DEFERRED_AFTER_429 } from "./ingestion-pool";
const jobs = [{ kind: "cb" as const, id: 1 }, { kind: "kw" as const, id: 2 }, { kind: "cb" as const, id: 3 }, { kind: "cb" as const, id: 4 }];
describe("historical provider request pressure", () => {
  it("stops Coinbase after a 429 without skipping Kalshi or reporting success", async () => {
    const execute = vi.fn(async (j: typeof jobs[number]) => {
      if (j.id === 1) throw new Error("api.exchange.coinbase.com HTTP 429");
      return j.id;
    });
    const result = await runIngestionJobs(jobs, execute);
    expect(execute.mock.calls.map(([j]) => j.id).sort()).toEqual([1, 2]);
    expect(result.map(r => r.status)).toEqual(["rejected", "fulfilled", "rejected", "rejected"]);
    expect(result[1]).toEqual({ status: "fulfilled", value: 2 });
  });
  it("serializes Coinbase requests and preserves result order", async () => {
    let active = 0, peak = 0;
    const result = await runIngestionJobs(jobs, async (j) => {
      if (j.kind === "cb") { active++; peak = Math.max(peak, active); await Promise.resolve(); active--; }
      return j.id;
    });
    expect(peak).toBe(1);
    expect(result).toEqual(jobs.map(j => ({ status: "fulfilled", value: j.id })));
  });
  it("does not treat an unrelated error as a provider rate limit", async () => {
    const result = await runIngestionJobs(jobs, async j => { if (j.id === 1) throw new Error("HTTP 500"); return j.id; });
    expect(result.map(r => r.status)).toEqual(["rejected", "fulfilled", "fulfilled", "fulfilled"]);
  });
});

describe("skipped vs failed provider requests", () => {
  const cooldown = "Coinbase historical request deferred during persisted provider cooldown";

  it("counts a cooldown-deferred Coinbase job as skipped, not failed", () => {
    expect(isDeferredCoinbaseSkip("cb", cooldown, cooldown)).toBe(true);
  });

  it("counts a job stopped after an upstream 429 as skipped", () => {
    expect(isDeferredCoinbaseSkip("cb", CB_DEFERRED_AFTER_429)).toBe(true);
    expect(isDeferredCoinbaseSkip("cb", CB_DEFERRED_AFTER_429, cooldown)).toBe(true);
  });

  it("still counts a real provider failure as failed", () => {
    expect(isDeferredCoinbaseSkip("cb", "api.exchange.coinbase.com HTTP 429", cooldown)).toBe(false);
    expect(isDeferredCoinbaseSkip("cb", "api.exchange.coinbase.com HTTP 500", cooldown)).toBe(false);
    expect(isDeferredCoinbaseSkip("cb", "network timeout", undefined)).toBe(false);
  });

  it("never excuses a Kalshi job", () => {
    expect(isDeferredCoinbaseSkip("kw", cooldown, cooldown)).toBe(false);
    expect(isDeferredCoinbaseSkip("kw", CB_DEFERRED_AFTER_429, cooldown)).toBe(false);
  });

  it("does not treat an empty message or an unmatched deferral as skipped", () => {
    expect(isDeferredCoinbaseSkip("cb", "", undefined)).toBe(false);
    expect(isDeferredCoinbaseSkip("cb", "", cooldown)).toBe(false);
    expect(isDeferredCoinbaseSkip("cb", cooldown, undefined)).toBe(false);
    expect(isDeferredCoinbaseSkip("cb", cooldown, "a different cooldown reason")).toBe(false);
  });
});
