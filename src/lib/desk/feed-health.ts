export type FeedHealth = "healthy" | "degraded" | "unavailable";

export interface FeedHealthInput {
  healthy: boolean;
  feedsLive: number;
  feedsTotal: number;
}

/** Display status is deliberately stricter than the model's minimum usable-feed gate. */
export function classifyFeedHealth(spot: FeedHealthInput | null | undefined): { status: FeedHealth; label: string } {
  if (!spot || spot.feedsLive <= 0 || spot.feedsTotal <= 0) {
    return { status: "unavailable", label: "Unavailable" };
  }
  if (spot.healthy && spot.feedsLive >= spot.feedsTotal) {
    return { status: "healthy", label: "Healthy" };
  }
  return { status: "degraded", label: "Degraded" };
}
