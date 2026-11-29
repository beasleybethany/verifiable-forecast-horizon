export const HISTORY_MINUTE_MS = 60_000;
export type HistoryLane = "recent" | "backfill";
export type HistoryJob = { kind: "cb" | "kw"; asset: { id: string }; historyLane?: HistoryLane };

/** Alternate the priority lane each minute; rotate the first asset every two
 * minutes. With a stable registry each asset/lane is first once in a full
 * cycle, even if later Coinbase jobs are deferred after HTTP 429. Kalshi
 * jobs are not reordered. No extra provider requests or immediate retries. */
export function orderHistoryJobs<T extends HistoryJob>(jobs: readonly T[], assetIds: readonly string[], now: number): T[] {
  if (!Number.isSafeInteger(now) || now < 0 || assetIds.length === 0 || new Set(assetIds).size !== assetIds.length) {
    throw new Error("Invalid historical ingestion scheduling inputs");
  }
  const minute = Math.floor(now / HISTORY_MINUTE_MS);
  const first = Math.floor(minute / 2) % assetIds.length;
  const preferred: HistoryLane = minute % 2 === 0 ? "recent" : "backfill";
  const rank = new Map(assetIds.map((_, i) => [assetIds[(first + i) % assetIds.length]!, i]));
  const cb = jobs.filter(j => j.kind === "cb");
  if (cb.some(j => !rank.has(j.asset.id) || (j.historyLane !== "recent" && j.historyLane !== "backfill"))) {
    throw new Error("Unknown Coinbase historical job identity");
  }
  const laneRank = (j: T) => j.historyLane === preferred ? 0 : 1;
  cb.sort((a,b) => laneRank(a) - laneRank(b) || rank.get(a.asset.id)! - rank.get(b.asset.id)!);
  let i = 0;
  return jobs.map(j => j.kind === "cb" ? cb[i++]! : j);
}

/** Freshness first: while any asset's recent candles are behind, the backfill lane
 * must not compete with the recent lane for the provider's rate limit. */
export function shouldQueueBackfill(recentBehind: boolean): boolean {
  return !recentBehind;
}
