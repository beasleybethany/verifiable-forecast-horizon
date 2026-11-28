import { createServerFn } from "@tanstack/react-start";
import { publicMinuteSignals, type MinuteSignal } from "./desk/minute-signals";

export const getMinuteSignals = createServerFn({ method: "GET" }).handler(async (): Promise<MinuteSignal[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("worker_runs").select("steps,ok")
      .eq("task","checkpoint").eq("trigger","scheduled-http")
      .order("started_at",{ ascending:false }).order("id",{ ascending:false }).limit(1).maybeSingle();
    if (error || !data || data.ok !== true) return [];
    return publicMinuteSignals(data.steps, Date.now());
  } catch {
    return [];
  }
});
