import { createServerFn } from "@tanstack/react-start";
import { classifyWorkerHeartbeat, type WorkerHeartbeatSnapshot } from "./desk/worker-heartbeat";

export const getWorkerHeartbeat = createServerFn({ method: "GET" }).handler(async (): Promise<WorkerHeartbeatSnapshot> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Derived from the public prediction log only; private worker run history is never read here.
    const { data: rec, error } = await supabaseAdmin.from("records")
      .select("captured_at")
      .eq("missed", false)
      .order("captured_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const data = rec ? { started_at: rec.captured_at, finished_at: rec.captured_at, ok: true } : null;
    if (!error) return classifyWorkerHeartbeat(data, Date.now());
  } catch {
    // Do not send database or credential errors to public clients.
  }
  return { status: "unavailable", startedAt: null, finishedAt: null };
});
