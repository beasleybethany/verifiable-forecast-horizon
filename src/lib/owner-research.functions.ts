import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ownerResearchStatus } from "./desk/owner-research";

/** The verified JWT subject is supplied by server middleware, never client input. */
export const getOwnerResearchStatus = createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(({context}) => ownerResearchStatus(context.userId,process.env["FORECAST_OWNER_USER_ID"]));

/** Private manual demo GET check; no order or live-account access. */
export const getOwnerDemoConnection = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context}) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    setResponseHeader("Vary", "Authorization");
    const { checkOwnerDemoConnection } = await import("./desk/owner-demo.server");
    return checkOwnerDemoConnection(context.userId,process.env["FORECAST_OWNER_USER_ID"],context.claims.is_anonymous === true || context.claims.role !== "authenticated");
  });
