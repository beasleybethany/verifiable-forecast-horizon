import { describe, expect, it, vi } from "vitest";
import { readScheduledCheckpointHeartbeat } from "./worker-heartbeat.server";
import type { Admin } from "./server/admin";

const now = Date.UTC(2026, 10, 27, 22);
const row = { started_at: new Date(now - 60_000).toISOString(), finished_at: new Date(now - 59_000).toISOString(), ok: true };
function mock(data: unknown, error: unknown = null) {
  const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data, error }) };
  const from = vi.fn().mockReturnValue(q);
  return { admin: { from } as unknown as Admin, from, q };
}
describe("scheduled heartbeat evidence source", () => {
  it("queries only actual scheduled checkpoint stages and exposes only public-safe fields", async () => {
    const { admin, from, q } = mock({ ...row, error: "private", steps: { secret: "private" } });
    expect(await readScheduledCheckpointHeartbeat(admin, () => now)).toEqual({ status: "healthy", startedAt: row.started_at, finishedAt: row.finished_at });
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("worker_runs");
    expect(q.select).toHaveBeenCalledWith("started_at, finished_at, ok");
    expect(q.eq.mock.calls).toEqual([["task","checkpoint"],["trigger","scheduled-http"]]);
    expect(q.order.mock.calls).toEqual([["started_at",{ascending:false}],["id",{ascending:false}]]);
    expect(q.limit).toHaveBeenCalledWith(1);
  });
  it("never infers scheduled success from prediction history", async () => {
    const { admin, from } = mock(null);
    expect(await readScheduledCheckpointHeartbeat(admin, () => now)).toEqual({ status: "never-recorded", startedAt: null, finishedAt: null });
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalledWith("records");
  });
  it("reports failed database reads as unavailable", async () => {
    expect(await readScheduledCheckpointHeartbeat(mock(row,{message:"private"}).admin, () => now)).toEqual({ status:"unavailable", startedAt:null, finishedAt:null });
    const { admin, q } = mock(null);
    q.maybeSingle.mockRejectedValue(new Error("private"));
    expect((await readScheduledCheckpointHeartbeat(admin, () => now)).status).toBe("unavailable");
  });
});
