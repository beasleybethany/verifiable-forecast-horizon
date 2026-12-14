import { createServerFn } from "@tanstack/react-start";
import { publicMinuteSignals, type MinuteSignal } from "./desk/minute-signals";

export const getMinuteSignals = createServerFn({ method: "GET" }).handler(async (): Promise<MinuteSignal[]> => {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await supabase.from("public_worker_snapshot").select("minute_signals,ok")
      .eq("id", true).abortSignal(AbortSignal.timeout(8000)).maybeSingle();
    if (error) throw new Error("Minute snapshot request unavailable");
    if (!data || data.ok !== true) return [];
    return publicMinuteSignals({ result: { minuteSignals: data.minute_signals } }, Date.now());
  } catch {
    throw new Error("Minute snapshot request unavailable");
  }
});
