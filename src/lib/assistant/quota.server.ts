/** Shared quota is fail-closed: no paid AI request if the database is unavailable. */
export async function reserveAssistantQuota(userId: string): Promise<"allowed" | "limited" | "unavailable"> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("reserve_assistant_quota", { p_subject: userId });
    if (error || typeof data !== "boolean") return "unavailable";
    return data ? "allowed" : "limited";
  } catch {
    return "unavailable";
  }
}
