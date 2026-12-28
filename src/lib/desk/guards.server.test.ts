import { describe, expect, it, vi } from "vitest";
import { kalshiGet } from "../kalshi.server";
import { FEATURE_VERSION } from "./features";
import { loadGuards } from "./guards.server";
import type { Admin } from "./server/admin";

vi.mock("../kalshi.server", () => ({
  kalshiGet: vi.fn().mockResolvedValue({ body: { series: { fee_type: "quadratic", fee_multiplier: 1 } } }),
}));

type Result = { data: unknown[] | null; error: { message: string } | null };
const empty: Result = { data: [], error: null };
function mockAdmin(results: Record<string, Result | Promise<Result>> = {}) {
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
  it.each(["models", "error_logs", "drift_alerts"])("blocks on failed %s lookup without exposing internal details", async (table) => {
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
  it("clears previous cache after a failed forced refresh", async () => {
    const good = mockAdmin();
    const bad = mockAdmin({ models: { data: null, error: { message: "test" } } });
    const guards = await loadGuards(good.admin, 0);
    expect(guards["BTC"]?.model).toBeNull();
    await expect(loadGuards(bad.admin, 0)).rejects.toThrow("Guard lookup unavailable");
    await expect(loadGuards(bad.admin)).rejects.toThrow("Guard lookup unavailable");
  });
  it("keeps the latest fee source and distinguishes rejected models from absent ones", async () => {
    const { admin, from } = mockAdmin({
      models: { data: [{ id: "legacy", asset: "BTC", status: "current_production", feature_version: FEATURE_VERSION, params: {} }], error: null },
    });
    const guards = await loadGuards(admin, 0);
    expect(guards["BTC"]?.model).toBeNull();
    expect(guards["BTC"]?.modelRejected).toBe(true);
    expect(guards["ETH"]?.modelRejected).toBe(false);
    expect(guards["BTC"]?.feeVerified).toBe(true);
    expect(from).not.toHaveBeenCalledWith("worker_runs");
  });
  it("prevents an older overlapping result from restoring the cache after a failed refresh", async () => {
    let resolveModels!: (result: Result) => void;
    const pending = new Promise<Result>((resolve) => { resolveModels = resolve; });
    const older = mockAdmin({ models: pending });
    const failed = mockAdmin({ models: { data: null, error: { message: "test" } } });
    const inFlight = loadGuards(older.admin, 0);
    await expect(loadGuards(failed.admin, 0)).rejects.toThrow("Guard lookup unavailable");
    resolveModels(empty);
    await inFlight;
    await expect(loadGuards(failed.admin)).rejects.toThrow("Guard lookup unavailable");
  });
});

describe("fee verification expiry", () => {
  it("does not renew verified fees on failed refresh and recovers after a successful refresh", async () => {
    vi.resetModules();
    const { loadGuards: isolatedLoadGuards } = await import("./guards.server");
    const mockedGet = vi.mocked(kalshiGet);
    const good = { body: { series: { fee_type: "quadratic", fee_multiplier: 1 } } };
    const { admin } = mockAdmin();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = Date.now();
      mockedGet.mockResolvedValue(good as Awaited<ReturnType<typeof kalshiGet>>);
      expect((await isolatedLoadGuards(admin, 0))["BTC"]?.feeVerified).toBe(true);
      vi.setSystemTime(start + 10 * 60_000 + 1);
      mockedGet.mockRejectedValue(new Error("provider unavailable"));
      const failed = await isolatedLoadGuards(admin, 0);
      expect(failed["BTC"]?.feeVerified).toBe(false);
      expect(failed["ETH"]?.feeVerified).toBe(false);
      expect(Object.values(failed).every((guard) => !guard.feeVerified)).toBe(true);
      vi.setSystemTime(start + 20 * 60_000 + 2);
      mockedGet.mockResolvedValue(good as Awaited<ReturnType<typeof kalshiGet>>);
      expect((await isolatedLoadGuards(admin, 0))["BTC"]?.feeVerified).toBe(true);
    } finally {
      vi.useRealTimers();
      mockedGet.mockResolvedValue(good as Awaited<ReturnType<typeof kalshiGet>>);
    }
  });
});

it("defers cold fee reads until quotes arrive and shares one eight-series refresh",async()=>{
  vi.resetModules();
  const {loadGuards:isolated}=await import("./guards.server");
  const {ASSETS}=await import("./assets");
  const get=vi.mocked(kalshiGet);
  get.mockClear();
  const good={body:{series:{fee_type:"quadratic",fee_multiplier:1}}} as Awaited<ReturnType<typeof kalshiGet>>;
  let finishMarket!:()=>void;
  const after=new Promise<void>(resolve=>{finishMarket=resolve;});
  let finishFee!:(value:typeof good)=>void;
  const feePending=new Promise<typeof good>(resolve=>{finishFee=resolve;});
  get.mockImplementation(()=>feePending);
  const one=mockAdmin(),two=mockAdmin();
  const first=isolated(one.admin,0,after),second=isolated(two.admin,0,after);
  expect(one.from).toHaveBeenCalledWith("models");
  expect(two.from).toHaveBeenCalledWith("error_logs");
  expect(get).not.toHaveBeenCalled();
  finishMarket();
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  expect(get).toHaveBeenCalledTimes(ASSETS.length);
  finishFee(good);
  for(const result of await Promise.all([first,second]))expect(result["BTC"]?.feeVerified).toBe(true);
  expect(get).toHaveBeenCalledTimes(ASSETS.length);
  get.mockResolvedValue(good);
});
