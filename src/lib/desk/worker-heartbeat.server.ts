import { classifyWorkerHeartbeat, type WorkerHeartbeatSnapshot } from "./worker-heartbeat";
import type { Admin } from "./server/admin";

export async function readScheduledCheckpointHeartbeat(admin: Admin, now: () => number = Date.now): Promise<WorkerHeartbeatSnapshot> {
  try {
    const { data, error } = await admin.from("worker_runs")
      .select("started_at, finished_at, ok")
      .eq("task", "checkpoint")
      .eq("trigger", "scheduled-http")
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error) return classifyWorkerHeartbeat(data, now());
  } catch {
    // Never substitute predictions or disclose raw database errors.
  }
  return { status: "unavailable", startedAt: null, finishedAt: null };
}
