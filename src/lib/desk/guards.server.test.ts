import { describe, expect, it, vi } from "vitest";
import { kalshiGet, kalshiPublicCooldownMs } from "../kalshi.server";
import { FEATURE_NAMES, FEATURE_VERSION } from "./features";
import { loadGuards } from "./guards.server";
import type { Admin } from "./server/admin";

vi.mock("../kalshi.server", () => ({
  kalshiPublicCooldownMs: vi.fn().mockReturnValue(0),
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

it("defers cold fee reads until quotes arrive and shares each series with bounded concurrency",async()=>{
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
  expect(get).toHaveBeenCalledTimes(5);
  finishFee(good);
  for(const result of await Promise.all([first,second]))expect(result["BTC"]?.feeVerified).toBe(true);
  expect(get).toHaveBeenCalledTimes(ASSETS.length);
  get.mockResolvedValue(good);
});

it("selected BTC does not fetch or wait for WTI, including overlapping all-market reads", async () => {
  vi.resetModules();
  const {loadGuards: isolated}=await import("./guards.server");
  const get=vi.mocked(kalshiGet);
  get.mockClear();
  const good={body:{series:{fee_type:"quadratic",fee_multiplier:1}}} as Awaited<ReturnType<typeof kalshiGet>>;
  let releaseOil!:(value:typeof good)=>void;
  let oilStarted!:()=>void;
  const oilPending=new Promise<typeof good>(resolve=>{releaseOil=resolve;});
  const started=new Promise<void>(resolve=>{oilStarted=resolve;});
  get.mockImplementation((path)=>path==="/series/KXWTI15M"?(oilStarted(),oilPending):Promise.resolve(good));
  try {
    const {admin}=mockAdmin();
    const selected=await isolated(admin,15_000,Promise.resolve(),["BTC"]);
    expect(selected["BTC"]?.feeVerified).toBe(true);
    expect(selected["OIL"]?.feeVerified).toBe(false);
    expect(get.mock.calls.map(c=>c[0])).toEqual(["/series/KXBTC15M"]);
    const full=isolated(admin,15_000);
    await started;
    const btc=await isolated(admin,15_000,Promise.resolve(),["BTC"]);
    expect(btc["BTC"]?.feeVerified).toBe(true);
    expect(get.mock.calls.filter(c=>c[0]==="/series/KXBTC15M")).toHaveLength(1);
    releaseOil(good);
    expect((await full)["OIL"]?.feeVerified).toBe(true);
  } finally { releaseOil(good); get.mockResolvedValue(good); }
});

it("recovers transient fees on ordinary demand after cooldown without refreshing other series",async()=>{
  vi.resetModules();
  const {loadGuards:isolated}=await import("./guards.server");
  const get=vi.mocked(kalshiGet), cooldown=vi.mocked(kalshiPublicCooldownMs);
  const good={body:{series:{fee_type:"quadratic",fee_multiplier:1}}} as Awaited<ReturnType<typeof kalshiGet>>;
  const mismatch={body:{series:{fee_type:"quadratic",fee_multiplier:2}}} as Awaited<ReturnType<typeof kalshiGet>>;
  const {admin}=mockAdmin();
  vi.useFakeTimers({toFake:["Date"]});
  try {
    const t=Date.now();
    get.mockReset().mockResolvedValueOnce(good).mockResolvedValueOnce(mismatch).mockRejectedValueOnce(new Error("429"));
    expect((await isolated(admin,0,undefined,["BTC"]))["BTC"]?.feeVerified).toBe(true);
    expect((await isolated(admin,0,undefined,["ETH"]))["ETH"]?.feeVerified).toBe(false);
    expect((await isolated(admin,0,undefined,["SOL"]))["SOL"]?.feeVerified).toBe(false);
    cooldown.mockReturnValue(60_000);
    vi.setSystemTime(t+31_000);
    expect((await isolated(admin,15_000,undefined,["SOL"]))["SOL"]?.feeVerified).toBe(false);
    expect(get).toHaveBeenCalledTimes(3);
    cooldown.mockReturnValue(0);
    get.mockResolvedValue(good);
    vi.setSystemTime(t+61_000);
    const result=await isolated(admin,15_000,undefined,["BTC","ETH","SOL"]);
    expect(result["BTC"]?.feeVerified).toBe(true);
    expect(result["ETH"]?.feeVerified).toBe(false);
    expect(result["SOL"]?.feeVerified).toBe(true);
    expect(get.mock.calls.map(c=>c[0])).toEqual(["/series/KXBTC15M","/series/KXETH15M","/series/KXSOL15M","/series/KXSOL15M"]);
    // An overlapping cache hit must not extend BTC's original evidence lifetime.
    vi.setSystemTime(t+600_001);
    await isolated(admin,15_000,undefined,["BTC"]);
    expect(get.mock.calls.filter(c=>c[0]==="/series/KXBTC15M")).toHaveLength(2);
  }finally{vi.useRealTimers();cooldown.mockReturnValue(0);get.mockResolvedValue(good);}
});

describe("live model isolation", () => {
  const n = FEATURE_NAMES.length;
  const params = { featureVersion: FEATURE_VERSION, featureNames: [...FEATURE_NAMES], mean: Array(n).fill(0), std: Array(n).fill(1), w: Array(n).fill(0), b: 3, iso: { x: [0, 1], y: [0, 1] }, regime: { sigma: [0, 1], vol30: [0, 1] } };
  const candidate = { id: "candidate", asset: "BTC", version: "shadow", feature_version: FEATURE_VERSION, validated: true, params };
  it.each(["experimental", "rejected"])("keeps %s parameters out of public/live guards", async (status) => {
    const { admin } = mockAdmin({ models: { data: [{ ...candidate, status }], error: null } });
    const guard = (await loadGuards(admin, 0))["BTC"]!;
    expect(guard.model).toBeNull();
    expect(guard.modelRejected).toBe(false);
    expect(guard.modelNote).toContain(status);
  });
  it("keeps a valid current model when a newer shadow candidate exists", async () => {
    const { admin } = mockAdmin({ models: { data: [{ ...candidate, status: "experimental" }, { ...candidate, id: "production", status: "current_production" }], error: null } });
    expect((await loadGuards(admin, 0))["BTC"]?.model?.id).toBe("production");
  });
  it("does not expose unvalidated current-production parameters", async () => {
    const { admin } = mockAdmin({ models: { data: [{ ...candidate, status: "current_production", validated: false }], error: null } });
    expect((await loadGuards(admin, 0))["BTC"]?.model).toBeNull();
  });
});
