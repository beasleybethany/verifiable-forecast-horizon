// Research-only eligibility gate. No order execution or network side effects.
export type MarketWindow = {
  ticker: string;
  assetClass: "crypto" | "commodity";
  opensAtMs: number;
  closesAtMs: number;
  observedAtMs: number;
  status: string;
  settlementRulesVerified: boolean;
  settlementSourceVerified: boolean;
  referenceFeedVerified: boolean;
  referenceObservedAtMs: number;
};
export type WindowEligibility =
  | { eligible: true; remainingSeconds: number }
  | { eligible: false; signal: "NO SIGNAL"; reason: string };

export function verifyMarketWindow(
  market: MarketWindow,
  nowMs: number,
  maxReferenceAgeMs: number,
): WindowEligibility {
  const reject = (reason: string): WindowEligibility => ({
    eligible: false, signal: "NO SIGNAL", reason,
  });
  const times = [nowMs, market.opensAtMs, market.closesAtMs,
    market.observedAtMs, market.referenceObservedAtMs, maxReferenceAgeMs];
  if (!times.every(Number.isFinite) || maxReferenceAgeMs <= 0)
    return reject("INVALID_TIMESTAMPS");
  if (!market.ticker.trim() || !["crypto", "commodity"].includes(market.assetClass))
    return reject("INVALID_MARKET");
  if (market.closesAtMs - market.opensAtMs !== 900000)
    return reject("NOT_15_MINUTE_WINDOW");
  if (market.status !== "active" || nowMs < market.opensAtMs || nowMs >= market.closesAtMs)
    return reject("MARKET_NOT_ACTIVE");
  if (market.observedAtMs > nowMs || nowMs - market.observedAtMs > 4000)
    return reject("STALE_MARKET");
  if (!market.settlementRulesVerified || !market.settlementSourceVerified)
    return reject("UNVERIFIED_SETTLEMENT");
  if (!market.referenceFeedVerified || market.referenceObservedAtMs > nowMs ||
      nowMs - market.referenceObservedAtMs > maxReferenceAgeMs)
    return reject("UNVERIFIED_OR_STALE_REFERENCE");
  const remainingSeconds = (market.closesAtMs - nowMs) / 1000;
  if (remainingSeconds < 180 || remainingSeconds > 330)
    return reject("OUTSIDE_RESEARCH_DECISION_WINDOW");
  return { eligible: true, remainingSeconds };
}
