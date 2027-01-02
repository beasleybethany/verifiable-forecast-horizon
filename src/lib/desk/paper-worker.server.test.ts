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
  expect(await runDeskWorker("test", "precise", target)).toMatchObject({ status: "missed", scope: "precise",
    preciseTiming:{reason:"grace_expired",targetAt:target,observedAt:target+33000,ageMs:33000,graceMs:5000} });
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
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:true,result:{alreadyCaptured:true,confirmed:rows.length,written:0,marketErrors:[],receiptConfirmation:{reason:"confirmed",confirmed:rows.length,expected:rows.length,returned:rows.length,validated:rows.length,lookupMs:expect.any(Number)}}});
  expect(query.limit).toHaveBeenCalledWith(rows.length+1);
  expect(loadMarkets).not.toHaveBeenCalled();
  expect(loadGuards).not.toHaveBeenCalled();
  expect(recordCheckpoints).not.toHaveBeenCalled();
  expect(runIngest).toHaveBeenCalledTimes(1);
});

it("retains the existing skip rule for already-durable earlier MISSING rows", async () => {
  const target = Date.parse("2026-12-21T02:06:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target+12000);
  const rows = receipts(6);
  rows[0]!.missed = true;
  mockReceipts(rows);
  const result = await runDeskWorker("test","paper");
  expect(result.tasks[0]).toMatchObject({result:{alreadyCaptured:true,confirmed:10,receiptConfirmation:{reason:"confirmed",validated:10}}});
  expect(receiptQuery).toHaveBeenCalledOnce();
  expect(loadMarkets).not.toHaveBeenCalled();
  expect(recordCheckpoints).not.toHaveBeenCalled();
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
  const query = mockReceipts(rows, fault === "database error" ? {code:"PGRST001",message:"private unavailable detail"} : null);
  if(fault === "thrown query") query.abortSignal.mockRejectedValue(new Error("offline"));
  const result = await runDeskWorker("test","paper");
  const reason = fault === "database error" ? "lookup_error" : fault === "thrown query" ? "lookup_rejected"
    : fault.startsWith("missing ") && fault !== "missing rules" ? "receipt_count_mismatch" : "invalid_receipt";
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:true,result:{receiptConfirmation:{reason,confirmed:0,expected:25,lookupMs:expect.any(Number)}}});
  if (fault === "database error") {
    expect(result.tasks[0]).toMatchObject({result:{receiptConfirmation:{errorCode:"PGRST001"}}});
    expect(JSON.stringify(result.tasks[0])).not.toContain("private unavailable detail");
  }
  expect(loadMarkets).toHaveBeenCalledTimes(1);
  expect(recordCheckpoints).toHaveBeenCalledTimes(1);
});

it.each(["returned", "rejected"])("retains recovery after a %s aborted lookup", async mode => {
  const target = Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target + 12000);
  const originalTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal,"timeout").mockImplementation(ms => ms===1500
    ? AbortSignal.abort(new DOMException("lookup expired", "TimeoutError")) : originalTimeout(ms));
  const query = mockReceipts(null, {code:"", message:"private abort detail"});
  if(mode==="rejected") query.abortSignal.mockRejectedValue(new Error("private transport detail"));
  const result = await runDeskWorker("test","paper");
  expect(result.tasks[0]).toMatchObject({result:{receiptConfirmation:{reason:"lookup_aborted",confirmed:0,expected:5,returned:null,validated:0,lookupMs:expect.any(Number)}}});
  expect(JSON.stringify(result.tasks[0])).not.toContain("private");
  expect(loadMarkets).toHaveBeenCalledOnce();
  expect(recordCheckpoints).toHaveBeenCalledOnce();
});

it("distinguishes a missing result without inventing a returned count", async () => {
  const target = Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target + 12000);
  mockReceipts(null);
  const result = await runDeskWorker("test","paper");
  expect(result.tasks[0]).toMatchObject({result:{receiptConfirmation:{reason:"lookup_no_data",confirmed:0,expected:5,returned:null,validated:0,lookupMs:expect.any(Number)}}});
  expect(recordCheckpoints).toHaveBeenCalledOnce();
});

it("records fallback confirmation evidence even if all Kalshi reads fail", async () => {
  const target = Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target+12000);
  mockReceipts(null,{code:"PGRST001",message:"private connection detail"});
  vi.mocked(loadMarkets).mockImplementationOnce(async(_now,errors)=>{
    errors.push("Kalshi HTTP 429 (public reads temporarily deferred)");
    return {views:[],signed:false};
  });
  const result=await runDeskWorker("test","paper");
  expect(result).toMatchObject({status:"partial",failedTasks:["paper_checkpoint"]});
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:false,result:{markets:0,written:0,marketErrorCount:1,receiptConfirmation:{reason:"lookup_error",confirmed:0,expected:5,errorCode:"PGRST001"}}});
  expect(JSON.stringify(result.tasks[0])).not.toContain("private connection detail");
  expect(loadMarkets).toHaveBeenCalledOnce();
  expect(recordCheckpoints).not.toHaveBeenCalled();
});

it("retains receipt diagnostics when market loading throws", async () => {
  const target=Date.parse("2026-12-21T02:03:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target+12000);
  mockReceipts(receipts(3).slice(1));
  vi.mocked(loadMarkets).mockRejectedValueOnce(new Error("Kalshi HTTP 429"));
  const result=await runDeskWorker("test","paper");
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:false,result:{receiptConfirmation:{reason:"receipt_count_mismatch",returned:4,expected:5,confirmed:0}}});
  expect(loadMarkets).toHaveBeenCalledOnce();
  expect(recordCheckpoints).not.toHaveBeenCalled();
});

it("never waits for receipt lookup in a timely fallback or the minute-11 paper entry", async () => {
  const now = vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-21T02:03:02Z"));
  const timely = await runDeskWorker("test","paper");
  expect(timely.tasks[0]).toMatchObject({result:{receiptConfirmation:{reason:"timely_fallback",lookupMs:null}}});
  now.mockReturnValue(Date.parse("2026-12-21T02:11:12Z"));
  const paperEntry = await runDeskWorker("test","paper");
  expect(paperEntry.tasks[0]).toMatchObject({result:{receiptConfirmation:{reason:"not_prediction_mark",lookupMs:null}}});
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


it("preserves an early worker entry as a rejected checkpoint with an exact signed age", async()=>{
  const target=Date.parse("2027-01-02T11:06:00Z");
  vi.spyOn(Date,"now").mockReturnValue(target-1);
  expect(await runDeskWorker("test","precise",target)).toMatchObject({status:"missed",tasks:[],
    preciseTiming:{reason:"too_early",targetAt:target,observedAt:target-1,ageMs:-1,graceMs:5000}});
  expect(loadMarkets).not.toHaveBeenCalled();expect(recordCheckpoints).not.toHaveBeenCalled();
});
it("records a bounded diagnosis if the precise window expires after worker entry but before capture",async()=>{
  const target=Date.parse("2027-01-02T11:06:00Z");
  vi.spyOn(Date,"now").mockReturnValueOnce(target+1000).mockReturnValue(target+5001);
  const result=await runDeskWorker("test","precise",target);
  expect(result.status).toBe("partial");
  expect(result.tasks[0]).toMatchObject({task:"paper_checkpoint",ok:false,result:{preciseTiming:{
    phase:"before_capture",workerStartedAt:target+1000,reason:"grace_expired",targetAt:target,
    observedAt:target+5001,ageMs:5001,graceMs:5000,
  }}});
  expect(loadMarkets).not.toHaveBeenCalled();expect(recordCheckpoints).not.toHaveBeenCalled();
});
