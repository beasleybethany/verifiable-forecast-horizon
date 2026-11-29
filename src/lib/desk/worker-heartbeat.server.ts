import { classifyWorkerHeartbeat, type WorkerHeartbeatSnapshot } from "./worker-heartbeat";
type PublicReader = Pick<typeof import("@/integrations/supabase/client").supabase, "from">;

export async function readScheduledCheckpointHeartbeat(client: PublicReader, now: () => number = Date.now): Promise<WorkerHeartbeatSnapshot> {
  try {
    const { data, error } = await client.from("public_worker_snapshot")
      .select("started_at, finished_at, ok")
      .eq("id", true)
      .maybeSingle();
    if (!error) return classifyWorkerHeartbeat(data, now());
  } catch {
    // Never substitute predictions or disclose raw database errors.
  }
  return { status: "unavailable", startedAt: null, finishedAt: null };
}
