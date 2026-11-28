export const HISTORY_MINUTE_MS = 60_000;
export type HistoryLane = "recent" | "backfill";
export type HistoryJob = { kind: "cb" | "kw"; asset: { id: string }; historyLane?: HistoryLane };

/** Alternate priority lane each minute and first asset every two minutes.
 * Keep all jobs and preserve Kalshi ordering; do not increase request volume
 * or retry immediately after a provider rate limit. */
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
