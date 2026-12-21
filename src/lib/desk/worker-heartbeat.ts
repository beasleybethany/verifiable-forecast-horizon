// Public-safe scheduler checkpoint heartbeat, not a claim about the entire pipeline.
export const HEARTBEAT_STALE_MS = 180_000;

export type HeartbeatRow = { started_at: string; finished_at: string | null; ok: boolean | null };
export type HeartbeatStatus = "never-recorded" | "running" | "healthy" | "failed" | "stale" | "unavailable";
export type WorkerHeartbeatSnapshot = {
  status: HeartbeatStatus;
  startedAt: string | null;
  finishedAt: string | null;
};

export function classifyWorkerHeartbeat(row: HeartbeatRow | null, now: number, staleMs = HEARTBEAT_STALE_MS): WorkerHeartbeatSnapshot {
  const empty = { startedAt: null, finishedAt: null };
  if (!Number.isFinite(now)) return { status: "unavailable", ...empty };
  if (!row) return { status: "never-recorded", ...empty };
  const started = Date.parse(row.started_at);
  const finished = row.finished_at === null ? null : Date.parse(row.finished_at);
  if (!Number.isFinite(started) || started > now ||
      (finished !== null && (!Number.isFinite(finished) || finished < started || finished > now)) ||
      (row.ok === null) !== (finished === null)) {
    return { status: "unavailable", ...empty };
  }
  const times = { startedAt: row.started_at, finishedAt: row.finished_at };
  if (now - started > staleMs) return { status: "stale", ...times };
  return { status: row.ok === null ? "running" : row.ok ? "healthy" : "failed", ...times };
}
