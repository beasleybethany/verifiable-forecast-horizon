// Read-only coverage: not part of the forecasting registry or any order path.
export const EXPANDED_SERIES = [
  {asset: "ZEC", series: "KXZEC15M"},
  {asset: "HYPE", series: "KXHYPE15M"},
  {asset: "BNB", series: "KXBNB15M"},
  {asset: "NEAR", series: "KXNEAR15M"},
] as const;
export type ExpandedMarket = {
  asset: string; series: string; ticker: string | null; reference: number | null;
  yesAsk: number | null; noAsk: number | null; windowEnd: number | null;
  observedAt: number; status: "observed" | "unverified" | "unavailable" | "paused";
};

/** Shed this optional work before and during core forecast/paper checkpoint minutes.
 * Not proof of account-wide quota isolation across separate runtimes. */
export function expandedReadsPaused(now: number): boolean {
  if (!Number.isFinite(now) || now<=0) return true;
  return [2,3,5,6,8,9,11,12].includes(Math.floor(now/60_000)%15);
}
