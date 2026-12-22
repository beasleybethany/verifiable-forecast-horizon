/** Presentation-only projection. Never changes forecast eligibility or model output. */
export function displayProbability(value: number | null, evidenceCurrent: boolean): number | null {
  return evidenceCurrent && value !== null && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}
export function probabilityLabel(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

export function estimateBlocker(input: {
  preview: boolean; stream: "connecting" | "healthy" | "stale" | "paused"; hasMarket: boolean;
  mappingVerified: boolean; quoteFresh: boolean; current: boolean; reason: string;
}): string {
  if (input.preview) return "Preview settings are on. Return to live inputs for a current estimate.";
  if (input.stream === "paused") return "Live checks are paused while viewing recorded evidence.";
  if (input.stream === "connecting") return "Waiting for Horizon to connect to market data.";
  if (input.stream === "stale") return "The last market update is out of date. Waiting for a fresh update.";
  if (!input.hasMarket) return "No current Kalshi contract quote is available for this asset.";
  if (!input.mappingVerified) return "The contract’s YES and NO rules haven’t been verified.";
  if (!input.quoteFresh) return "The Kalshi quote is out of date. Waiting for a fresh quote.";
  if (!input.current) return input.reason;
  return input.reason;
}
