// Server-only application-side protective exits for filled Kalshi positions.
// Kalshi's V2 API provides reduce-only IOC orders, not native stop-loss/take-profit
// orders. The scheduled worker evaluates this table and submits a reducing-only IOC
// when the current bid crosses a configured level.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProtectionPlanRow, ProtectionStorageDatabase } from "./protection-storage.types";
import { kalshiGetForMode, placeKalshiOrder } from "@/lib/kalshi.server";
import { num, type RawMarket } from "./markets.server";
import { iso, type Admin } from "./server/admin";

type PlanRow = ProtectionPlanRow;

// Retain the generated privileged client and its fetch/auth configuration.
// Only its schema type is extended for the pending migration.
function protectionStorage(admin: Admin) {
  return admin as unknown as SupabaseClient<ProtectionStorageDatabase>;
}

export type ProtectionRegistration =
  | { status: "armed"; planId: string; message: string }
  | { status: "not_armed"; message: string };

export type ProtectionMonitorResult = {
  checked: number;
  triggered: number;
  exited: number;
  expired: number;
  errors: string[];
};

export function dollarsToCents(value: string | null): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const cents = Math.round(parsed * 100);
  return cents >= 1 && cents <= 99 ? cents : null;
}

function fixedCount(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("Kalshi returned an invalid contract count");
  return parsed;
}

export function validateProtectionLevels(entryPriceCents: number, stopLossCents?: number, takeProfitCents?: number): string | null {
  if (stopLossCents == null && takeProfitCents == null) return "At least one protective level is required";
  if (stopLossCents != null && (stopLossCents < 1 || stopLossCents > 99 || stopLossCents >= entryPriceCents)) {
    return "Stop loss must be between 1 and 99 cents and below the entry price";
  }
  if (takeProfitCents != null && (takeProfitCents < 1 || takeProfitCents > 99 || takeProfitCents <= entryPriceCents)) {
    return "Take profit must be between 1 and 99 cents and above the entry price";
  }
  return null;
}

export function protectionTrigger(
  currentPriceCents: number,
  stopLossCents: number | null,
  takeProfitCents: number | null,
): "stop_loss" | "take_profit" | null {
  if (stopLossCents != null && currentPriceCents <= stopLossCents) return "stop_loss";
  if (takeProfitCents != null && currentPriceCents >= takeProfitCents) return "take_profit";
  return null;
}

export async function ensureProtectionStorage(admin: Admin): Promise<void> {
  const { error } = await protectionStorage(admin).from("trading_protection_plans").select("id").limit(1);
  if (error) throw new Error("Protective exits are not available: " + error.message);
}

export async function registerProtectionPlan(
  admin: Admin,
  input: {
    mode: "demo" | "live";
    ticker: string;
    side: "YES" | "NO";
    entryOrderId: string;
    entryClientOrderId: string;
    entryCount: number;
    entryPriceCents: number;
    stopLossCents?: number;
    takeProfitCents?: number;
  },
): Promise<ProtectionRegistration> {
  const validation = validateProtectionLevels(input.entryPriceCents, input.stopLossCents, input.takeProfitCents);
  if (validation) throw new Error(validation);
  const now = iso(Date.now());
  const { data, error } = await protectionStorage(admin).from("trading_protection_plans").insert({
    mode: input.mode,
    ticker: input.ticker,
    side: input.side,
    entry_order_id: input.entryOrderId,
    entry_client_order_id: input.entryClientOrderId,
    entry_count: input.entryCount,
    remaining_count: input.entryCount,
    entry_price_cents: input.entryPriceCents,
    stop_loss_cents: input.stopLossCents ?? null,
    take_profit_cents: input.takeProfitCents ?? null,
    status: "open",
    opened_at: now,
    updated_at: now,
  }).select("id").single();
  if (error || !data) throw new Error("Protective plan insert failed: " + (error?.message ?? "no row returned"));
  return {
    status: "armed",
    planId: data.id,
    message: "Reducing-only protective exits are armed; the scheduled worker checks once per minute.",
  };
}

function marketFromBody(body: unknown): RawMarket | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const value = record["market"] ?? body;
  if (!value || typeof value !== "object") return null;
  const market = value as RawMarket;
  return typeof market.ticker === "string" ? market : null;
}

function marketBidCents(market: RawMarket, side: "YES" | "NO"): number | null {
  const dollars = side === "YES" ? market.yes_bid_dollars : market.no_bid_dollars;
  const value = num(dollars);
  if (value == null) return null;
  const cents = Math.round(value * 100);
  return cents >= 0 && cents <= 99 ? cents : null;
}

function planMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
}

export async function monitorProtectionPlans(admin: Admin, now: number): Promise<ProtectionMonitorResult> {
  const storage = protectionStorage(admin);
  const { data, error } = await storage.from("trading_protection_plans")
    .select("*")
    .eq("status", "open")
    .order("updated_at", { ascending: true })
    .limit(100);
  if (error) throw new Error("Protective plan lookup failed: " + error.message);
  const plans = (data ?? []) as PlanRow[];
  const result: ProtectionMonitorResult = { checked: 0, triggered: 0, exited: 0, expired: 0, errors: [] };

  for (const plan of plans) {
    try {
      const quote = await kalshiGetForMode<{ market?: RawMarket }>(
        plan.mode === "demo" ? "demo" : "live",
        "/markets/" + encodeURIComponent(plan.ticker),
      );
      const market = marketFromBody(quote.body);
      if (!market) throw new Error("Kalshi returned no market for " + plan.ticker);
      if (market.status !== "open" && market.status !== "active") {
        const { error: closeError } = await storage.from("trading_protection_plans").update({
          status: "expired",
          trigger_reason: "market_closed_before_protection_trigger",
          closed_at: iso(now),
          updated_at: iso(now),
        }).eq("id", plan.id).eq("status", "open");
        if (closeError) throw closeError;
        result.expired += 1;
        continue;
      }

      const current = marketBidCents(market, plan.side === "YES" ? "YES" : "NO");
      if (current == null) continue;
      result.checked += 1;
      const trigger = protectionTrigger(current, plan.stop_loss_cents, plan.take_profit_cents);
      if (!trigger) {
        const { error: markError } = await storage.from("trading_protection_plans").update({
          last_price_cents: current,
          updated_at: iso(now),
        }).eq("id", plan.id).eq("status", "open");
        if (markError) throw markError;
        continue;
      }

      const { data: claim, error: claimError } = await storage.from("trading_protection_plans").update({
        status: "triggering",
        last_price_cents: current,
        trigger_reason: trigger,
        triggered_at: iso(now),
        updated_at: iso(now),
      }).eq("id", plan.id).eq("status", "open").select("id").maybeSingle();
      if (claimError) throw claimError;
      if (!claim) continue;
      result.triggered += 1;

      const exitClientOrderId = crypto.randomUUID();
      const exit = await placeKalshiOrder({
        mode: plan.mode === "demo" ? "demo" : "live",
        ticker: plan.ticker,
        side: plan.side === "YES" ? "YES" : "NO",
        count: plan.remaining_count,
        priceCents: current,
        clientOrderId: exitClientOrderId,
        confirmLive: true,
        orderKind: "exit",
      });
      const filled = fixedCount(exit.fillCount);
      const remaining = Math.max(0, plan.remaining_count - filled);
      const { error: finishError } = await storage.from("trading_protection_plans").update({
        status: remaining === 0 ? "exited" : "open",
        remaining_count: remaining,
        exit_order_id: exit.orderId,
        exit_client_order_id: exit.clientOrderId,
        exit_fill_count: filled,
        exit_price_cents: current,
        last_attempt_at: iso(now),
        last_error: filled === 0 ? "Protective exit IOC received no fill" : null,
        closed_at: remaining === 0 ? iso(now) : null,
        updated_at: iso(now),
      }).eq("id", plan.id);
      if (finishError) throw finishError;
      if (remaining === 0) result.exited += 1;
    } catch (error) {
      const message = planMessage(error);
      result.errors.push(plan.ticker + ": " + message);
      await storage.from("trading_protection_plans").update({
        status: "open",
        last_attempt_at: iso(now),
        last_error: message,
        updated_at: iso(now),
      }).eq("id", plan.id).eq("status", "triggering");
    }
  }
  return result;
}
