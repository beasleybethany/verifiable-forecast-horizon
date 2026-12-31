// Read-only coverage: not part of the forecasting registry or any order path.
export const EXPANDED_SERIES = [
  {asset: "ZEC", series: "KXZEC15M"},
  {asset: "HYPE", series: "KXHYPE15M"},
  {asset: "BNB", series: "KXBNB15M"},
  {asset: "NEAR", series: "KXNEAR15M"},
] as const;
// Kalshi's listed fifteen_min single-asset series, checked 2026-12-31.
// Separate from EXPANDED_SERIES so the existing market-favorite worker does not
// gain more scheduled requests, paper policies or database writes.
export const ADDITIONAL_SERIES = [
  {asset: "ADA", series: "KXADA15M"},
  {asset: "BCH", series: "KXBCH15M"},
  {asset: "TON", series: "KXTON15M"},
  {asset: "COPPER", series: "KXCOPPER15M"},
  {asset: "PLATINUM", series: "KXPLATINUM15M"},
  {asset: "PALLADIUM", series: "KXPALLADIUM15M"},
  {asset: "NATURAL GAS", series: "KXNATGAS15M"},
  {asset: "BRENT", series: "KXBRENT15M"},
  {asset: "COFFEE", series: "KXCOFFEE15M"},
] as const;

export const COVERAGE_GROUPS = {
  existing: EXPANDED_SERIES,
  crypto: ADDITIONAL_SERIES.slice(0, 3),
  metals: ADDITIONAL_SERIES.slice(3, 6),
  commodities: ADDITIONAL_SERIES.slice(6),
} as const;
export type CoverageGroup = keyof typeof COVERAGE_GROUPS;
export const COVERAGE_GROUP_IDS = ["existing", "crypto", "metals", "commodities"] as const;
export type CoverageSeries = (typeof COVERAGE_GROUPS)[CoverageGroup][number];

export type ExpandedMarket = {
  asset: string; series: string; ticker: string | null; reference: number | null;
  yesAsk: number | null; noAsk: number | null; windowEnd: number | null;
  yesDirection: "UP" | "DOWN" | null;
  observedAt: number; status: "observed" | "unverified" | "unavailable" | "paused" | "no-current";
};

/** Shed this optional work before and during core forecast/paper checkpoint minutes
 * (including minute 10 before the separate minute-11 paper capture).
 * Not proof of account-wide quota isolation across separate runtimes. */
export function expandedReadsPaused(now: number): boolean {
  if (!Number.isFinite(now) || now<=0) return true;
  return [2,3,5,6,8,9,10,11,12].includes(Math.floor(now/60_000)%15);
}
