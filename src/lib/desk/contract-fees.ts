// Only the existing standard single-contract quadratic schedule is supported.
// Unknown, waived, overridden, changing or stale fees never imply zero cost.
export const FEE_EVIDENCE_MAX_AGE_MS = 30_000;
export interface ContractFeeEvidence {
  ticker: string;
  eventTicker: string;
  seriesTicker: string;
  checkedAt: number;
  windowEnd: number;
  schedule: "standard-quadratic";
}
export interface FeeMarket {
  ticker: string;
  event_ticker?: unknown;
  fee_waiver_expiration_time?: unknown;
  close_time: string;
}
const obj = (v: unknown): Record<string, unknown> | null => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const ticker = (v: unknown): v is string => typeof v === "string" && /^[A-Z0-9_-]{1,160}$/.test(v);

export function verifyContractFeeEvidence(market: FeeMarket, seriesTicker: string, seriesBody: unknown, eventBody: unknown, changesBody: unknown, checkedAt: number): ContractFeeEvidence | null {
  const end = Date.parse(market.close_time);
  if (!Number.isFinite(checkedAt) || !Number.isFinite(end) || end <= checkedAt ||
      !ticker(market.ticker) || !ticker(market.event_ticker) || !ticker(seriesTicker) ||
      !market.ticker.startsWith(market.event_ticker + "-") || !market.event_ticker.startsWith(seriesTicker + "-")) return null;
  const waiver = market.fee_waiver_expiration_time;
  if (waiver !== null && (typeof waiver !== "string" || !Number.isFinite(Date.parse(waiver)) || Date.parse(waiver) > checkedAt)) return null;
  const series = obj(obj(seriesBody)?.["series"]);
  const event = obj(obj(eventBody)?.["event"]);
  const changes = obj(changesBody);
  if (!series || series["ticker"] !== seriesTicker || series["fee_type"] !== "quadratic" || series["fee_multiplier"] !== 1 ||
      !event || event["event_ticker"] !== market.event_ticker || event["series_ticker"] !== seriesTicker ||
      event["fee_type_override"] !== null || event["fee_multiplier_override"] !== null ||
      !changes || !Array.isArray(changes["event_fee_changes"]) || changes["event_fee_changes"].length !== 0 || changes["cursor"] !== "") return null;
  return { ticker: market.ticker, eventTicker: market.event_ticker, seriesTicker, checkedAt, windowEnd: end, schedule: "standard-quadratic" };
}

export function hasVerifiedContractFee(evidence: ContractFeeEvidence | null | undefined, market: { ticker: string; windowEnd: number }, now: number): boolean {
  return !!evidence && evidence.schedule === "standard-quadratic" && evidence.ticker === market.ticker &&
    evidence.windowEnd === market.windowEnd && Number.isFinite(now) && Number.isFinite(evidence.checkedAt) &&
    now >= evidence.checkedAt && now - evidence.checkedAt <= FEE_EVIDENCE_MAX_AGE_MS && now < market.windowEnd;
}
