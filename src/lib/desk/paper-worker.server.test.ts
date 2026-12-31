import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runDeskWorker } from "./worker.server";
import { recordCheckpoints } from "./checkpoint.server";
import { loadGuards } from "./guards.server";
import { loadMarkets } from "./markets.server";
import { settlePending } from "./settle.server";
import { monitorProtectionPlans } from "./protection.server";
import { runTrain } from "./train.server";
import { maybeDispatchTelegramAlerts } from "./telegram.server";
import { runIngest } from "./ingest.server";
import { ASSETS } from "./assets";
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
const { receiptQuery } = vi.hoisted(() => ({ receiptQuery: vi.fn() }));
vi.mock("./server/admin", () => ({
  iso: (t: number) => new Date(t).toISOString(),
  logChecks: vi.fn(),
  getAdmin: () => ({ rpc: () => ({ abortSignal: () => ({ data: "lease" }) }), from: receiptQuery }),
}));
vi.mock("./worker-task.server", () => ({
  WorkerStageFailure: class extends Error { constructor(message: string, readonly evidence?: unknown) { super(message); } },
  runWorkerTask: async (_: unknown, task: string, _trigger: string, cb: () => Promise<unknown>) => {
    try { return { task, ok: true, result: await cb() }; }
    catch (cause) { return { task, ok: false, result: (cause as { evidence?: unknown })?.evidence }; }
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  receiptQuery.mockReset();
});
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


function receipts(mark: number) {
  const start = Date.parse("2026-12-21T02:00:00Z");
  return [3,6,9,11,12].filter(m => m <= mark).flatMap(m =>
    ASSETS.filter(a => a.kind === "crypto").map(a => ({
      asset: a.id, ticker: a.series + "-26DEC202115-15", kind: m === 11 ? "paper" : "prediction", minute: m,
      window_start: new Date(start).toISOString(), window_end: new Date(start + 900_000).toISOString(),
      scheduled_at: new Date(start + m * 60_000).toISOString(), captured_at: new Date(start + m * 60_000 + 1500).toISOString(),
      missed: false, reference: 123, rules_sha256: "a".repeat(64),
    })));
}

function mockReceipts(data: unknown, error: unknown = null) {
  const abortSignal = vi.fn().mockResolvedValue({data,error});
  const query = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), abortSignal};
  receiptQuery.mockReturnValue(query);
  return query;
}

it.each([3,6,9,12])("avoids a second quote request at mark %s only for complete durable receipts", async mark => {
  const target = Date.parse("2026-12-21T02:00:00Z") + mark * 60_000;
  vi.spyOn(Date,"now").mockReturnValue(target + 12000);
  const rows = receipts(mark);
  const query = mockReceipts(rows);
  const result = await runDeskWorker("test","paper");
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:true,result:{alreadyCaptured:true,confirmed:rows.length,written:0,marketErrors:[]}});
  expect(query.limit).toHaveBeenCalledWith(rows.length+1);
  expect(loadMarkets).not.toHaveBeenCalled();
  expect(loadGuards).not.toHaveBeenCalled();
  expect(recordCheckpoints).not.toHaveBeenCalled();
  expect(runIngest).toHaveBeenCalledTimes(1);
});

it.each(["missing earlier","missing current","duplicate","late current","missed current","wrong round","wrong kind","wrong asset ticker","inconsistent ticker","missing rules","database error","thrown query"])("retains recovery when receipts are uncertain: %s", async fault => {
  const target = Date.parse("2026-12-21T02:12:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target + 12000);
  const rows = receipts(12);
  const last = rows.at(-1)!;
  switch(fault) {
    case "missing earlier": rows.shift(); break;
    case "missing current": rows.pop(); break;
    case "duplicate": rows[rows.length-1] = rows[rows.length-2]!; break;
    case "late current": last.captured_at = new Date(target+6000).toISOString(); break;
    case "missed current": last.missed = true; break;
    case "wrong round": last.window_end = new Date(target+120000).toISOString(); break;
    case "wrong kind": last.kind = "paper"; break;
    case "wrong asset ticker": last.ticker = "KXBTC15M-other"; break;
    case "inconsistent ticker": last.ticker += "-other"; break;
    case "missing rules": last.rules_sha256 = ""; break;
  }
  const query = mockReceipts(rows, fault === "database error" ? {message:"unavailable"} : null);
  if(fault === "thrown query") query.abortSignal.mockRejectedValue(new Error("offline"));
  await runDeskWorker("test","paper");
  expect(loadMarkets).toHaveBeenCalledTimes(1);
  expect(recordCheckpoints).toHaveBeenCalledTimes(1);
});

it("never waits for receipt lookup in a timely fallback or the minute-11 paper entry", async () => {
  const now = vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-21T02:03:02Z"));
  await runDeskWorker("test","paper");
  now.mockReturnValue(Date.parse("2026-12-21T02:11:12Z"));
  await runDeskWorker("test","paper");
  expect(receiptQuery).not.toHaveBeenCalled();
  expect(loadMarkets).toHaveBeenCalledTimes(2);
});

it("records bounded stage timings in the existing spot_ingest worker result", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-21T02:02:01Z"));
  const result = await runDeskWorker("test", "spot");
  expect(result.tasks[0]).toMatchObject({task:"spot_ingest",ok:true,result:{timing:{wallMs:expect.any(Number),provider:{workMs:expect.any(Number)},database:{workMs:expect.any(Number)},rowPreparation:{workMs:expect.any(Number)}}}});
});


it("retains timing evidence on fatal spot ingestion and fails closed", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-21T02:02:01Z"));
  vi.mocked(runIngest).mockRejectedValueOnce(new Error("ingest_bounds unavailable"));
  const result = await runDeskWorker("test", "spot");
  expect(result).toMatchObject({ status: "partial", failedTasks: ["spot_ingest"] });
  expect(result.tasks[0]).toMatchObject({ task: "spot_ingest", ok: false, result: { timing: { wallMs: expect.any(Number) } } });
  expect(monitorProtectionPlans).not.toHaveBeenCalled();
});

it("defaults an unspecified worker mode to paper and never enters legacy full stages",async()=>{
  vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-21T02:10:01Z"));
  const result=await runDeskWorker("test");
  expect(result).toMatchObject({status:"ok",scope:"paper",protectiveExitsSkipped:true});
  expect(settlePending).toHaveBeenCalledOnce();
  expect(runIngest).toHaveBeenCalledOnce();
  expect(monitorProtectionPlans).not.toHaveBeenCalled();
  expect(runTrain).not.toHaveBeenCalled();
  expect(maybeDispatchTelegramAlerts).not.toHaveBeenCalled();
});
