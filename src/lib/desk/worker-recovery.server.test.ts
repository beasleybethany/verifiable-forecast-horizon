import { describe, expect, it, vi } from "vitest";
import { recoverInterruptedRuns } from "./worker-recovery.server";
import type { Admin } from "./server/admin";

describe("abandoned worker telemetry recovery", () => {
  it("only repairs unfinished rows older than the lease and preserves already closed rows", async () => {
    const read: Record<string,ReturnType<typeof vi.fn>> = {};
    for (const k of ["select","is","lt","order"]) read[k] = vi.fn(()=>read);
    read["limit"] = vi.fn().mockResolvedValue({data:[{id:1},{id:2}],error:null});
    const write: Record<string,ReturnType<typeof vi.fn>> = {};
    for (const k of ["update","in","is"]) write[k] = vi.fn(()=>write);
    write["select"] = vi.fn().mockResolvedValue({data:[{id:1}],error:null});
    const admin={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(write)} as unknown as Admin;
    const now = 600_000;
    expect(await recoverInterruptedRuns(admin,now,180_000)).toBe(1);
    expect(read["lt"]).toHaveBeenCalledWith("started_at",new Date(now-180_000).toISOString());
    expect(write["in"]).toHaveBeenCalledWith("id",[1,2]);
    expect(write["is"]).toHaveBeenCalledWith("finished_at",null);
    expect(write["is"]).toHaveBeenCalledWith("ok",null);
    expect(write["update"]).toHaveBeenCalledWith(expect.objectContaining({ok:false}));
  });
});
