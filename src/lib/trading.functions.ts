import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isConfiguredOwner } from "@/lib/desk/owner-research";
import { getTradingEnvSnapshot } from "@/lib/desk/trading-env";
import { placeKalshiOrder } from "@/lib/kalshi.server";

const ownerMiddleware = [requireSupabaseAuth];

function requireConfiguredOwner(userId: string) {
  if (!isConfiguredOwner(userId, process.env["FORECAST_OWNER_USER_ID"])) {
    throw new Error("Owner access required");
  }
}

export const getTradingStatus = createServerFn({ method: "GET" })
  .middleware(ownerMiddleware)
  .handler(({ context }) => {
    requireConfiguredOwner(context.userId);
    return getTradingEnvSnapshot();
  });

const orderInput = z.object({
  mode: z.enum(["demo", "live"]),
  ticker: z.string().trim().toUpperCase().regex(/^KX(BTC|ETH|SOL|XRP|DOGE)15M-[A-Z0-9-]{1,80}$/),
  side: z.enum(["YES", "NO"]),
  count: z.number().int().min(1).max(1000),
  priceCents: z.number().int().min(1).max(99),
  clientOrderId: z.string().uuid(),
  confirmLive: z.boolean(),
});

export const placeTradingOrder = createServerFn({ method: "POST" })
  .middleware(ownerMiddleware)
  .inputValidator((value) => orderInput.parse(value))
  .handler(async ({ context, data }) => {
    requireConfiguredOwner(context.userId);
    if (data.mode === "live" && !data.confirmLive) throw new Error("Live order confirmation required");
    return placeKalshiOrder(data);
  });
