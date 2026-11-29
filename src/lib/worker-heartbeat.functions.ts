import { createServerFn } from "@tanstack/react-start";
import type { WorkerHeartbeatSnapshot } from "./desk/worker-heartbeat";

export const getWorkerHeartbeat = createServerFn({ method: "GET" }).handler(async (): Promise<WorkerHeartbeatSnapshot> => {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { readScheduledCheckpointHeartbeat } = await import("./desk/worker-heartbeat.server");
    return await readScheduledCheckpointHeartbeat(supabase);
  } catch {
    return { status: "unavailable", startedAt: null, finishedAt: null };
  }
});
