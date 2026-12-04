import type { DeskState } from "./desk/types";
import { NO_GUARDS, type Guards } from "./desk/forecast";
import { checkKalshiAuth } from "./kalshi.server";
import { loadMarkets } from "./desk/markets.server";
// Public dashboard reads must not invoke checkpoint or settlement writers.
// The authenticated scheduled worker owns those operations and their lease.
export async function readDeskState(): Promise<DeskState> {
  const t0 = Date.now();
  const errors: string[] = [];
  const [kalshiAuth, loaded] = await Promise.all([checkKalshiAuth(), loadMarkets(t0, errors)]);
  let guards: Record<string, Guards> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadGuards } = await import("./desk/guards.server");
    guards = await loadGuards(supabaseAdmin).catch(() => { errors.push("Safety guard data unavailable"); return {}; });
  } catch {
    errors.push("Research storage unavailable");
  }
  for (const m of loaded.views) guards[m.asset] ??= NO_GUARDS;
  return { type: "state", serverNow: Date.now(), kalshiAuth, signedRequests: loaded.signed, markets: loaded.views, guards, errors, latencyMs: Date.now() - t0, checkpointsWritten: 0, settlementsWritten: 0 };
}

let pending: Promise<DeskState> | undefined;

/** Coalesce simultaneous public polls; no credential values or account data are returned. */
export async function serveDeskState(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  if (request.method !== "GET") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, Allow: "GET" } });
  }
  try {
    pending ??= readDeskState().finally(() => { pending = undefined; });
    return Response.json(await pending, { headers });
  } catch {
    return Response.json({ error: "Market snapshot unavailable" }, { status: 503, headers });
  }
}