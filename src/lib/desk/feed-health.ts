import { CRITICAL_FEED_MAX_AGE_SEC } from "./forecast";

export type FeedHealth = "healthy" | "degraded" | "unavailable";

export interface FeedHealthInput {
  healthy: boolean;
  feedsLive: number;
  feedsTotal: number;
}

const UNAVAILABLE = { status: "unavailable", label: "Unavailable" } as const;

/** Critical exchange feeds must meet the same freshness bound used by forecast quality. */
export function isCriticalFeedFresh(ageMs: number): boolean {
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= CRITICAL_FEED_MAX_AGE_SEC * 1000;
}

/** Display status is deliberately stricter than the model's minimum usable-feed gate. */
export function classifyFeedHealth(spot: FeedHealthInput | null | undefined): { status: FeedHealth; label: string } {
  if (
    !spot ||
    !Number.isSafeInteger(spot.feedsLive) ||
    !Number.isSafeInteger(spot.feedsTotal) ||
    spot.feedsLive < 0 ||
    spot.feedsTotal <= 0 ||
    spot.feedsLive > spot.feedsTotal ||
    spot.feedsLive === 0
  ) {
    return UNAVAILABLE;
  }
  if (spot.healthy && spot.feedsLive === spot.feedsTotal) {
    return { status: "healthy", label: "Healthy" };
  }
  return { status: "degraded", label: "Degraded" };
}
