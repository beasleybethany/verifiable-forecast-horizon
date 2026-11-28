import type { MinuteSignal } from "./minute-signals";
import type { MarketView } from "./types";

const MINUTE_MS = 60_000;
const STALE_MS = 90_000;
type MarketIdentity = Pick<MarketView, "asset" | "ticker" | "windowStart" | "windowEnd" | "reference" | "mappingVerified">;
type ClosingDirection = "UP" | "DOWN" | "NO BIAS" | "UNAVAILABLE";

/** Display-only direction. Reject expired or mismatched contract evidence even
 * if a query cache still contains a previously successful server response. */
export function currentClosingEstimate(snapshot: MinuteSignal | undefined, market: MarketIdentity | undefined, now: number): {
  direction: ClosingDirection;
  probability: number | null;
  reason: string;
  current: boolean;
} {
  const unavailable = (reason: string) => ({ direction: "UNAVAILABLE" as const, probability: null, reason, current: false });
  if (!snapshot || !market) return unavailable(snapshot?.reason ?? "Current contract or snapshot unavailable");
  const { scheduledAt, observedAt, windowEnd, pUp } = snapshot;
  if (!Number.isFinite(now) || !Number.isSafeInteger(market.windowStart) || !Number.isSafeInteger(market.windowEnd) ||
      market.windowEnd - market.windowStart !== 15 * MINUTE_MS ||
      now < market.windowStart || now >= market.windowEnd ||
      snapshot.asset !== market.asset || !snapshot.ticker || snapshot.ticker !== market.ticker ||
      windowEnd !== market.windowEnd) return unavailable("Snapshot does not match the active 15-minute contract");
  if (!Number.isSafeInteger(scheduledAt) || scheduledAt % MINUTE_MS !== 0 ||
      scheduledAt < market.windowStart || scheduledAt > now || now - scheduledAt >= STALE_MS ||
      observedAt == null || !Number.isSafeInteger(observedAt) || observedAt < scheduledAt ||
      observedAt >= scheduledAt + MINUTE_MS || observedAt >= market.windowEnd || observedAt > now) {
    return unavailable("Snapshot unavailable or expired");
  }
  if (!market.mappingVerified || market.reference == null || !Number.isFinite(market.reference) || market.reference <= 0 ||
      pUp == null || !Number.isFinite(pUp) || pUp < 0 || pUp > 1 ||
      (snapshot.quality !== "HIGH" && snapshot.quality !== "MEDIUM")) return unavailable(snapshot.reason || "Insufficient evidence");
  return { direction: pUp === 0.5 ? "NO BIAS" : pUp > 0.5 ? "UP" : "DOWN", probability: Math.max(pUp, 1-pUp), reason: snapshot.reason, current: true };
}
