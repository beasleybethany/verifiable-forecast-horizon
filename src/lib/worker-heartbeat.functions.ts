import { createServerFn } from "@tanstack/react-start";
import { classifyWorkerHeartbeat, type WorkerHeartbeatSnapshot } from "./desk/worker-heartbeat";

export const getWorkerHeartbeat = createServerFn({ method: "GET" }).handler(async (): Promise<WorkerHeartbeatSnapshot> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("worker_runs")
      .select("started_at, finished_at, ok")
      .eq("task", "checkpoint")
      .eq("trigger", "scheduled-http")
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error) return classifyWorkerHeartbeat(data, Date.now());
  } catch {
    // Do not send database or credential errors to public clients.
  }
  return { status: "unavailable", startedAt: null, finishedAt: null };
});
