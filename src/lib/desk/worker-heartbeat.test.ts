import { describe, expect, it } from "vitest";
import { classifyWorkerHeartbeat, HEARTBEAT_STALE_MS, type HeartbeatRow } from "./worker-heartbeat";

const now = Date.UTC(2026, 10, 27, 22);
const at = (ms: number) => new Date(ms).toISOString();
const completed: HeartbeatRow = { started_at: at(now - 60000), finished_at: at(now - 50000), ok: true };

describe("scheduled checkpoint heartbeat", () => {
  it("distinguishes no recorded execution from an unavailable lookup", () => {
    expect(classifyWorkerHeartbeat(null, now).status).toBe("never-recorded");
    expect(classifyWorkerHeartbeat(null, NaN).status).toBe("unavailable");
  });
  it("reports a recent successful checkpoint with its timestamps", () => {
    expect(classifyWorkerHeartbeat(completed, now)).toEqual({
      status: "healthy", startedAt: completed.started_at, finishedAt: completed.finished_at,
    });
  });
  it("reports recent failed and unfinished checkpoints separately", () => {
    expect(classifyWorkerHeartbeat({ ...completed, ok: false }, now).status).toBe("failed");
    expect(classifyWorkerHeartbeat({ ...completed, ok: null, finished_at: null }, now).status).toBe("running");
  });
  it("marks old starts stale even when the stage was successful or remains unfinished", () => {
    const started_at = at(now - HEARTBEAT_STALE_MS - 1);
    expect(classifyWorkerHeartbeat({ ...completed, started_at }, now).status).toBe("stale");
    expect(classifyWorkerHeartbeat({ started_at, ok: null, finished_at: null }, now).status).toBe("stale");
    expect(classifyWorkerHeartbeat({ ...completed, started_at: at(now - HEARTBEAT_STALE_MS) }, now).status).toBe("healthy");
  });
  it("rejects invalid, future and contradictory timestamps", () => {
    expect(classifyWorkerHeartbeat({ ...completed, started_at: "bad" }, now).status).toBe("unavailable");
    expect(classifyWorkerHeartbeat({ ...completed, started_at: at(now + 1) }, now).status).toBe("unavailable");
    expect(classifyWorkerHeartbeat({ ...completed, finished_at: at(now + 1) }, now).status).toBe("unavailable");
    expect(classifyWorkerHeartbeat({ ...completed, finished_at: at(now - 70000) }, now).status).toBe("unavailable");
    expect(classifyWorkerHeartbeat({ ...completed, finished_at: null }, now).status).toBe("unavailable");
    expect(classifyWorkerHeartbeat({ ...completed, ok: null }, now).status).toBe("unavailable");
  });
});
