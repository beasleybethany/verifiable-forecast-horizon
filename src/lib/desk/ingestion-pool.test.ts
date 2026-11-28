import { describe, expect, it, vi } from "vitest";
import { runIngestionJobs } from "./ingestion-pool";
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
