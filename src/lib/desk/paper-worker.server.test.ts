import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runDeskWorker } from "./worker.server";
import { recordCheckpoints } from "./checkpoint.server";
import { loadGuards } from "./guards.server";
import { loadMarkets } from "./markets.server";
import { settlePending } from "./settle.server";
import { monitorProtectionPlans } from "./protection.server";
import { maybeDispatchTelegramAlerts } from "./telegram.server";
import { runIngest } from "./ingest.server";
import { repairSettledHistory } from "./settled-history.server";

vi.mock("./markets.server", () => ({ loadMarkets: vi.fn(() => ({ views: [{}] })) }));
vi.mock("./guards.server", () => ({ loadGuards: vi.fn(() => ({})) }));
vi.mock("./checkpoint.server", () => ({ recordCheckpoints: vi.fn(() => ({ written: 0, checks: [] })) }));
vi.mock("./settle.server", () => ({ settlePending: vi.fn(() => ({ settled: 0, checks: [] })) }));
vi.mock("./ingest.server", () => ({ runIngest: vi.fn(() => ({ candles: 5, health: { healthy: true }, checks: [] })) }));
vi.mock("./settled-history.server", async (orig) => ({ ...await orig<typeof import("./settled-history.server")>(), repairSettledHistory: vi.fn(() => ({status:"complete",inserted:1})) }));
vi.mock("./audit.server", () => ({ runAudit: vi.fn() }));
vi.mock("./train.server", () => ({ runTrain: vi.fn() }));
vi.mock("./telegram.server", () => ({ maybeDispatchTelegramAlerts: vi.fn() }));
vi.mock("./protection.server", () => ({ monitorProtectionPlans: vi.fn() }));
vi.mock("./worker-recovery.server", () => ({ recoverInterruptedRuns: vi.fn() }));
vi.mock("./server/admin", () => ({
  iso: (t: number) => new Date(t).toISOString(),
  logChecks: vi.fn(),
  getAdmin: () => ({ rpc: () => ({ abortSignal: () => ({ data: "lease" }) }) }),
}));
vi.mock("./worker-task.server", () => ({
  WorkerStageFailure: class extends Error {},
  runWorkerTask: async (_: unknown, task: string, _trigger: string, cb: () => Promise<unknown>) => {
    try { return { task, ok: true, result: await cb() }; }
    catch { return { task, ok: false }; }
  },
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

it.each([["11", true, false], ["10", false, true], ["02", false, false]])(
  "minute %s never reaches order management or Telegram in paper mode",
  async (minute, capture, settle) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(`2026-12-21T02:${minute}:01Z`));
    const result = await runDeskWorker("test", "paper");
    expect(result).toMatchObject({ status: "ok", scope: "paper", alertsSkipped: true, protectiveExitsSkipped: true });
    expect(loadMarkets).toHaveBeenCalledTimes(Number(capture));
    expect(recordCheckpoints).toHaveBeenCalledTimes(Number(capture));
    if (capture) expect(vi.mocked(recordCheckpoints).mock.calls[0]?.[5]).toBe(true);
    expect(settlePending).toHaveBeenCalledTimes(Number(settle));
    expect(runIngest).toHaveBeenCalledTimes(1);
    expect(repairSettledHistory).not.toHaveBeenCalled();
    expect(monitorProtectionPlans).not.toHaveBeenCalled();
    expect(maybeDispatchTelegramAlerts).not.toHaveBeenCalled();
  },
);

it("runs only the requested timely checkpoint and never ingests, settles or sends orders in precision scope", async () => {
  const target = Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date, "now").mockReturnValue(target + 1000);
  expect(await runDeskWorker("test", "precise", target)).toMatchObject({ status: "ok", scope: "precise" });
  expect(vi.mocked(recordCheckpoints).mock.calls[0]?.[6]).toBe(target);
  expect(loadGuards).toHaveBeenCalledWith(expect.anything(),0,undefined,["BTC","ETH","SOL","XRP","DOGE"]);
  expect(runIngest).not.toHaveBeenCalled();
  expect(repairSettledHistory).not.toHaveBeenCalled();
  expect(settlePending).not.toHaveBeenCalled();
  expect(monitorProtectionPlans).not.toHaveBeenCalled();
  expect(maybeDispatchTelegramAlerts).not.toHaveBeenCalled();
});

it("rejects a 33-second late precision request before fetching any markets", async () => {
  const target = Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date, "now").mockReturnValue(target + 33000);
  expect(await runDeskWorker("test", "precise", target)).toMatchObject({ status: "missed", scope: "precise" });
  expect(loadMarkets).not.toHaveBeenCalled();
  expect(recordCheckpoints).not.toHaveBeenCalled();
});

it("runs official history only after spot ingestion in the minute-13 paper slot", async () => {
  vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-21T02:13:20Z"));
  const result = await runDeskWorker("test","paper");
  expect(result).toMatchObject({status:"ok",scope:"paper",protectiveExitsSkipped:true});
  expect(result.tasks.map(t=>t.task)).toEqual(["spot_ingest","paper_history"]);
  expect(repairSettledHistory).toHaveBeenCalledTimes(1);
  expect(monitorProtectionPlans).not.toHaveBeenCalled();
  expect(maybeDispatchTelegramAlerts).not.toHaveBeenCalled();
});
