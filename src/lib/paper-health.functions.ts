import { createServerFn } from "@tanstack/react-start";
import { PAPER_HEALTH_STAGES, PAPER_HEALTH_RECENT_RUNS, paperHealthReadout, type PaperHealthStage, type PaperHealthSnapshot } from "./desk/paper-health";

export const getPaperHealth = createServerFn({ method: "GET" }).handler(async (): Promise<PaperHealthSnapshot[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const stages = (Object.keys(PAPER_HEALTH_STAGES) as PaperHealthStage[])
    .filter(stage => !stage.startsWith("paper_favorite_") || process.env["PAPER_MARKET_FAVORITE"] === "on");
  const rows = await Promise.all(stages.map(async stage => {
    const { data, error } = await supabaseAdmin.from("worker_runs").select("started_at,finished_at,ok,error")
      .eq("trigger", "scheduled-http-paper").eq("task", stage).order("started_at", { ascending: false })
      .limit(PAPER_HEALTH_RECENT_RUNS).abortSignal(AbortSignal.timeout(4000));
    return { stage, data, unavailable: !!error };
  }));
  const now = Date.now();
  return rows.map(({ stage, data, unavailable }) => paperHealthReadout(stage, data ?? [], unavailable ? NaN : now));
});
