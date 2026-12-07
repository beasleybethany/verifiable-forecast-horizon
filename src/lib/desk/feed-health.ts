export type FeedHealth = "healthy" | "degraded" | "unavailable";

export interface FeedHealthInput {
  healthy: boolean;
  feedsLive: number;
  feedsTotal: number;
}

const UNAVAILABLE = { status: "unavailable", label: "Unavailable" } as const;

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

/** A recent socket receipt is not proof of a recent exchange event. */
export function isFreshCriticalFeed(
  feed: { ageMs: number; latencyMs: number | null },
  maxAgeMs = 4_000,
  maxLatencyMs = 4_000,
): boolean {
  return Number.isFinite(feed.ageMs) &&
    feed.ageMs >= 0 &&
    feed.ageMs <= maxAgeMs &&
    feed.latencyMs !== null &&
    Number.isFinite(feed.latencyMs) &&
    feed.latencyMs >= 0 &&
    feed.latencyMs <= maxLatencyMs;
}

// Receipt freshness and transport latency are independent; their sum is the
// actual event age. A freshly received replay must never become live evidence.
export function isFreshExchangeEvent(feed: { ageMs: number; latencyMs: number | null }, maxAgeMs = 4_000): boolean {
  return isFreshCriticalFeed(feed, maxAgeMs, maxAgeMs) &&
    feed.latencyMs !== null && feed.ageMs + feed.latencyMs <= maxAgeMs;
}

export const MAX_FEED_DISAGREEMENT_PCT = 0.15;
export function hasAgreedPrices(spreadPct: number | null): boolean {
  return spreadPct !== null && Number.isFinite(spreadPct) && spreadPct >= 0 && spreadPct < MAX_FEED_DISAGREEMENT_PCT;
}
