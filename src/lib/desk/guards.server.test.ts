import { describe, expect, it, vi } from "vitest";
import { loadGuards } from "./guards.server";
import type { Admin } from "./server/admin";

type Result = { data: unknown[] | null; error: { message: string } | null };
const empty: Result = { data: [], error: null };
function mockAdmin(results: Record<string, Result> = {}) {
  const from = vi.fn((table: string) => {
    const query = {
      select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(results[table] ?? empty),
    };
    return query;
  });
  return { admin: { from } as unknown as Admin, from };
}

describe("required guard reads", () => {
  it.each(["models", "error_logs", "drift_alerts", "worker_runs"])("blocks on failed %s lookup without exposing internal details", async (table) => {
    const { admin } = mockAdmin({ [table]: { data: null, error: { message: "synthetic private database error" } } });
    await expect(loadGuards(admin, 0)).rejects.toThrow(/^Guard lookup unavailable:/);
    await expect(loadGuards(admin, 0)).rejects.not.toThrow("synthetic private");
  });
  it("rejects missing data even if no error was returned", async () => {
    const { admin } = mockAdmin({ models: { data: null, error: null } });
    await expect(loadGuards(admin, 0)).rejects.toThrow("Guard lookup unavailable: models");
  });
  it.each(["error_logs", "drift_alerts"])("does not ignore truncated %s safety results", async (table) => {
    const { admin } = mockAdmin({ [table]: { data: Array.from({ length: 51 }, () => ({})), error: null } });
    await expect(loadGuards(admin, 0)).rejects.toThrow("Guard lookup incomplete");
  });
  it("blocks on a failed production-model settled outcome query", async () => {
    const { admin } = mockAdmin({
      models: { data: [{ id: "test", asset: "BTC", status: "current_production" }], error: null },
      records: { data: null, error: { message: "synthetic private error" } },
    });
    await expect(loadGuards(admin, 0)).rejects.toThrow("Guard lookup unavailable: BTC settled outcomes");
  });
  it("distinguishes a rejected stored model from an absent one", async () => {
    const { admin } = mockAdmin({
      models: { data: [{ id: "test", asset: "BTC", status: "current_production", params: {} }], error: null },
    });
    const guards = await loadGuards(admin, 0);
    expect(guards["BTC"]?.model).toBeNull();
    expect(guards["BTC"]?.modelRejected).toBe(true);
    expect(guards["ETH"]?.modelRejected).toBe(false);
  });
  it("clears previous cache after a failed forced refresh", async () => {
    const good = mockAdmin();
    const bad = mockAdmin({ models: { data: null, error: { message: "test" } } });
    const guards = await loadGuards(good.admin, 0);
    expect(guards["BTC"]?.model).toBeNull();
    await expect(loadGuards(bad.admin, 0)).rejects.toThrow("Guard lookup unavailable");
    await expect(loadGuards(bad.admin)).rejects.toThrow("Guard lookup unavailable");
  });
});
