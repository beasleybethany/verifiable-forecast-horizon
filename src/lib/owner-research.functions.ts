import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ownerResearchStatus } from "./desk/owner-research";

/** The verified JWT subject is supplied by server middleware, never client input. */
export const getOwnerResearchStatus = createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(({context}) => ownerResearchStatus(context.userId,process.env["FORECAST_OWNER_USER_ID"]));
