import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isConfiguredOwner } from "@/lib/desk/owner-research";
import { getTradingEnvSnapshot } from "@/lib/desk/trading-env";
import { kalshiGetForMode, placeKalshiOrder } from "@/lib/kalshi.server";
import { getAdmin } from "@/lib/desk/server/admin";
import {
  dollarsToCents,
  ensureProtectionStorage,
  getProtectionRiskSnapshot,
  registerProtectionPlan,
} from "@/lib/desk/protection.server";
import {
  RISK_POLICY,
  entryRiskError,
  normalizeProtectionLevels,
} from "@/lib/desk/risk-policy";
import type { RawMarket } from "@/lib/desk/markets.server";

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
  count: z.number().int().min(1).max(RISK_POLICY.maxContractsPerOrder),
  priceCents: z.number().int().min(RISK_POLICY.minEntryPriceCents).max(RISK_POLICY.maxEntryPriceCents),
  stopLossCents: z.number().int().min(1).max(99).optional(),
  takeProfitCents: z.number().int().min(1).max(99).optional(),
  clientOrderId: z.string().uuid(),
  confirmLive: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.mode === "live" && value.stopLossCents == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stopLossCents"], message: "Live orders require an explicit stop loss." });
  }
  if (value.mode === "live" && value.takeProfitCents == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["takeProfitCents"], message: "Live orders require an explicit take profit." });
  }
  if (value.stopLossCents != null && value.stopLossCents >= value.priceCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stopLossCents"], message: "Stop loss must be below the entry price." });
  }
  if (value.takeProfitCents != null && value.takeProfitCents <= value.priceCents) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["takeProfitCents"], message: "Take profit must be above the entry price." });
  }
});

function marketCents(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const cents = Math.round(parsed * 100);
  return cents >= 1 && cents <= 99 ? cents : null;
}

function marketFromBody(body: unknown): RawMarket | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const value = record["market"] ?? body;
  if (!value || typeof value !== "object") return null;
  const market = value as RawMarket;
  return typeof market.ticker === "string" ? market : null;
}

async function preflightMarket(
  mode: "demo" | "live",
  ticker: string,
  side: "YES" | "NO",
): Promise<{ askCents: number; spreadCents: number }> {
  const quote = await kalshiGetForMode<{ market?: RawMarket }>(
    mode,
    "/markets/" + encodeURIComponent(ticker),
  );
  const market = marketFromBody(quote.body);
  if (!market) throw new Error("Order blocked: Kalshi returned no market data.");
  if (market.status !== "open" && market.status !== "active") {
    throw new Error("Order blocked: market is not open or active.");
  }
  const bidCents = marketCents(side === "YES" ? market.yes_bid_dollars : market.no_bid_dollars);
  const askCents = marketCents(side === "YES" ? market.yes_ask_dollars : market.no_ask_dollars);
  if (bidCents == null || askCents == null || askCents < bidCents) {
    throw new Error("Order blocked: a reliable bid/ask quote is unavailable.");
  }
  return { askCents, spreadCents: askCents - bidCents };
}

export const placeTradingOrder = createServerFn({ method: "POST" })
  .middleware(ownerMiddleware)
  .inputValidator((value) => orderInput.parse(value))
  .handler(async ({ context, data }) => {
    requireConfiguredOwner(context.userId);
    if (data.mode === "live") {
      throw new Error("Live trading is disabled in this research-only build.");
    }
    if (data.mode === "live" && !data.confirmLive) throw new Error("Live order confirmation required");

    // Protection storage is required before any entry. This prevents an accepted
    // order from becoming an unmanaged position when the database is unavailable.
    const admin = await getAdmin();
    await ensureProtectionStorage(admin);
    const [quote, riskSnapshot] = await Promise.all([
      preflightMarket(data.mode, data.ticker, data.side),
      getProtectionRiskSnapshot(admin),
    ]);
    const riskError = entryRiskError({
      count: data.count,
      entryPriceCents: data.priceCents,
      stopLossCents: data.stopLossCents,
      takeProfitCents: data.takeProfitCents,
      spreadCents: quote.spreadCents,
      askCents: quote.askCents,
      openPositions: riskSnapshot.openPositions,
      realizedDailyPnlCents: riskSnapshot.realizedDailyPnlCents,
    });
    if (riskError) throw new Error("Order blocked by risk gate: " + riskError);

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
    if (!Number.isSafeInteger(filledCount) || filledCount <= 0) {
      return {
        ...receipt,
        protection: {
          status: "not_armed" as const,
          message: "No contracts filled, so no protective plan was armed.",
        },
      };
    }

    // A fill can be a cent or two away from the submitted limit. Recalculate
    // levels from the actual average and clamp any stale user level to a safe side.
    const entryPriceCents = dollarsToCents(receipt.averageFillPrice) ?? data.priceCents;
    const defaults = normalizeProtectionLevels(entryPriceCents);
    const stopLossCents = data.stopLossCents == null || data.stopLossCents >= entryPriceCents
      ? defaults.stopLossCents
      : data.stopLossCents;
    const takeProfitCents = data.takeProfitCents == null || data.takeProfitCents <= entryPriceCents
      ? defaults.takeProfitCents
      : data.takeProfitCents;
    const adjusted = stopLossCents !== data.stopLossCents || takeProfitCents !== data.takeProfitCents;

    try {
      const protection = await registerProtectionPlan(admin, {
        mode: data.mode,
        ticker: data.ticker,
        side: data.side,
        entryOrderId: receipt.orderId,
        entryClientOrderId: receipt.clientOrderId,
        entryCount: filledCount,
        entryPriceCents,
        stopLossCents,
        takeProfitCents,
      });
      return {
        ...receipt,
        protection: adjusted
          ? { ...protection, message: protection.message + " A fill-price adjustment applied the safe default level." }
          : protection,
      };
    } catch (error) {
      throw new Error(
        "Order was accepted by Kalshi but its protective plan could not be stored; do not retry. " +
        (error instanceof Error ? error.message : "Check the position and order history."),
      );
    }
  });
