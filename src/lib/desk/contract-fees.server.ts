// Read-only provider requests, bounded cache and shared in-flight lookup.
import { kalshiGet } from "../kalshi.server";
import { FEE_EVIDENCE_MAX_AGE_MS, verifyContractFeeEvidence, type ContractFeeEvidence, type FeeMarket } from "./contract-fees";

const cache = new Map<string, { at: number; evidence: ContractFeeEvidence | null }>();
const inFlight = new Map<string, Promise<ContractFeeEvidence | null>>();
const ticker = (value: unknown): value is string => typeof value === "string" && /^[A-Z0-9_-]{1,160}$/.test(value);

export async function loadContractFeeEvidence(market: FeeMarket, series: string): Promise<ContractFeeEvidence | null> {
  if (!ticker(market.ticker) || !ticker(market.event_ticker) || !ticker(series)) return null;
  const key = JSON.stringify([market.ticker, market.event_ticker, market.close_time, market.fee_waiver_expiration_time, series]);
  const now = Date.now();
  const previous = cache.get(key);
  if (previous && now >= previous.at && now - previous.at < (previous.evidence ? FEE_EVIDENCE_MAX_AGE_MS : 10_000)) return previous.evidence;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const event = encodeURIComponent(market.event_ticker);
  const task = (async () => {
    let evidence: ContractFeeEvidence | null = null;
    try {
      const [s, e, changes] = await Promise.all([
        kalshiGet<unknown>(`/series/${encodeURIComponent(series)}`),
        kalshiGet<unknown>(`/events/${event}`),
        kalshiGet<unknown>(`/events/fee_changes?event_ticker=${event}&limit=1000`),
      ]);
      evidence = verifyContractFeeEvidence(market, series, s.body, e.body, changes.body, now);
    } catch { /* unavailable evidence never establishes verified fees */ }
    if (cache.size >= 100) cache.clear();
    cache.set(key, { at: now, evidence });
    return evidence;
  })();
  inFlight.set(key, task);
  try { return await task; } finally { inFlight.delete(key); }
}
