import { describe, expect, it, vi } from "vitest";
import { runWorkerTask, WorkerStageFailure } from "./worker-task.server";
import type { Admin } from "./server/admin";

function mockAdmin(finishErrors: ({ message: string } | null)[] = [], startError: { message: string } | null = null) {
  const single = vi.fn().mockResolvedValue({ data: startError ? null : { id: 17 }, error: startError });
  const startAbort = vi.fn().mockReturnValue({ single });
  const select = vi.fn().mockReturnValue({ abortSignal: startAbort });
  const insert = vi.fn().mockReturnValue({ select });
  let index = 0;
  const maybeSingle = vi.fn().mockImplementation(async () => ({ data: { id: 17 }, error: finishErrors[index++] ?? null }));
  const finishAbort = vi.fn().mockReturnValue({ maybeSingle });
  const is = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ abortSignal: finishAbort }) });
  const eq = vi.fn().mockReturnValue({ is });
  const update = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ insert, update });
  return { admin: { from } as unknown as Admin, insert, update, eq, startAbort, finishAbort };
}

describe("worker task logging", () => {
  it("records successful stage completion", async () => {
    const { admin, update, eq, startAbort, finishAbort } = mockAdmin();
    const result = await runWorkerTask(admin, "checkpoint", "test", async () => ({ written: 2 }));
    expect(result).toMatchObject({ task: "checkpoint", ok: true, result: { written: 2 } });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ ok: true, finished_at: expect.any(String) }));
    expect(eq).toHaveBeenCalledWith("id", 17);
    expect(startAbort).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(finishAbort).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it("records stage failure and returns a failed result when the log is durable", async () => {
    const { admin, update } = mockAdmin();
    const result = await runWorkerTask(admin, "checkpoint", "test", async () => { throw new Error("provider failed"); });
    expect(result).toMatchObject({ ok: false, error: "provider failed" });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: "provider failed" }));
  });

  it("persists sanitized structured evidence for an explicitly unhealthy stage", async () => {
    const {admin,update}=mockAdmin();
    const evidence={status:"no_new_candles",succeeded:5,deferred:0,failed:0};
    const result=await runWorkerTask(admin,"ingest","test",async()=>{throw new WorkerStageFailure("Ingestion unhealthy",evidence);});
    expect(result).toMatchObject({ok:false,error:"Ingestion unhealthy",result:evidence});
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ok:false,steps:expect.objectContaining({result:evidence})}));
  });

  it("aborts if the stage failure cannot be saved", async () => {
    const { admin } = mockAdmin([{ message: "database unavailable" }]);
    await expect(runWorkerTask(admin, "checkpoint", "test", async () => { throw new Error("provider failed"); }))
      .rejects.toThrow("worker run failure log (checkpoint): database unavailable");
  });

  it("records failure if saving a successful completion fails", async () => {
    const { admin, update } = mockAdmin([{ message: "completion write failed" }, null]);
    const result = await runWorkerTask(admin, "checkpoint", "test", async () => "done");
    expect(result.ok).toBe(false);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false }));
  });

  it("does not run a stage without its initial worker-run record", async () => {
    const { admin, update } = mockAdmin([], { message: "insert failed" });
    const run = vi.fn();
    await expect(runWorkerTask(admin, "checkpoint", "test", run)).rejects.toThrow("worker run start (checkpoint): insert failed");
    expect(run).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
