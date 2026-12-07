// Shared server-only types/helpers for the background worker. Import only from *.server.ts modules.
import type { Json } from "@/integrations/supabase/types";

export type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
export const getAdmin = async (): Promise<Admin> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export interface Check {
  fingerprint: string;
  ok: boolean;
  category: string;
  severity: "low" | "medium" | "high";
  asset?: string | null;
  message: string;
  blocks?: boolean;
  evidence?: unknown;
  repair?: string | null;
}

/** Opens/updates failing checks and closes passing ones with verification evidence (never closed without it). */
export async function logChecks(admin: Admin, checks: Check[], signal?: AbortSignal) {
  if (!checks.length) return;
  const request = admin.rpc("log_checks", { p: checks as unknown as Json });
  const { error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw new Error(`log_checks: ${error.message}`);
}

export const iso = (ms: number) => new Date(ms).toISOString();
export const asJson = (v: unknown) => v as NonNullable<Json>;
