import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isConfiguredOwner } from "@/lib/desk/owner-research";
import { getTradingEnvSnapshot } from "@/lib/desk/trading-env";
import { placeKalshiOrder } from "@/lib/kalshi.server";
import { getAdmin } from "@/lib/desk/server/admin";
import {
  dollarsToCents,
  ensureProtectionStorage,
  registerProtectionPlan,
} from "@/lib/desk/protection.server";

const ownerMiddleware = [requireSupabaseAuth] as const;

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
  stopLossCents: z.number().int().min(1).max(99).optional(),
  takeProfitCents: z.number().int().min(1).max(99).optional(),
  clientOrderId: z.string().uuid(),
  confirmLive: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.stopLossCents == null && value.takeProfitCents == null && value.mode === "live") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stopLossCents"], message: "Live orders require a stop loss or take profit." });
  }
  if (value.stopLossCents != null && value.stopLossCents >= value.priceCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stopLossCents"], message: "Stop loss must be below the entry price." });
  }
  if (value.takeProfitCents != null && value.takeProfitCents <= value.priceCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["takeProfitCents"], message: "Take profit must be above the entry price." });
  }
});

export const placeTradingOrder = createServerFn({ method: "POST" })
  .middleware(ownerMiddleware)
  .inputValidator((value) => orderInput.parse(value))
  .handler(async ({ context, data }) => {
    requireConfiguredOwner(context.userId);
    if (data.mode === "live" && !data.confirmLive) throw new Error("Live order confirmation required");
    const hasProtection = data.stopLossCents != null || data.takeProfitCents != null;
    const admin = hasProtection ? await getAdmin() : null;
    if (admin) await ensureProtectionStorage(admin);
    const receipt = await placeKalshiOrder({
      mode: data.mode,
      ticker: data.ticker,
      side: data.side,
      count: data.count,
      priceCents: data.priceCents,
      clientOrderId: data.clientOrderId,
      confirmLive: data.confirmLive,
      orderKind: "entry",
    });
    const filledCount = Number(receipt.fillCount);
    if (!hasProtection || !Number.isSafeInteger(filledCount) || filledCount <= 0 || !admin) {
      return {
        ...receipt,
        protection: {
          status: hasProtection ? "not_armed" as const : "disabled" as const,
          message: hasProtection ? "No contracts filled, so no protective plan was armed." : "No protective levels were requested.",
        },
      };
    }
    try {
      const protection = await registerProtectionPlan(admin, {
        mode: data.mode,
        ticker: data.ticker,
        side: data.side,
        entryOrderId: receipt.orderId,
        entryClientOrderId: receipt.clientOrderId,
        entryCount: filledCount,
        entryPriceCents: dollarsToCents(receipt.averageFillPrice) ?? data.priceCents,
        ...(data.stopLossCents == null ? {} : { stopLossCents: data.stopLossCents }),
        ...(data.takeProfitCents == null ? {} : { takeProfitCents: data.takeProfitCents }),
      });
      return { ...receipt, protection };
    } catch (error) {
      throw new Error(
        "Order was accepted by Kalshi but its protective plan could not be stored; do not retry. " +
        (error instanceof Error ? error.message : "Check the position and order history."),
      );
    }
  });
