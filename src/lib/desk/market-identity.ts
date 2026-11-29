// Adapted from the prior Liquidity Intelligence market-core selection and
// MarketSignal Atlas ambiguity gates. No I/O or change to settlement/grading.
type Candidate = { ticker: string; market_type?: string; status: string; open_time: string; close_time: string };
const CONTRACT_MS = 15 * 60_000;

export function isCurrentMarket(value: unknown, series: string, now: number): value is Candidate {
  if (!value || typeof value !== "object" || !Number.isFinite(now) || !series) return false;
  const m = value as Partial<Candidate>;
  if (typeof m.ticker !== "string" || !m.ticker.startsWith(series + "-") ||
      m.ticker.length <= series.length + 1 ||
      m.market_type !== "binary" || (m.status !== "active" && m.status !== "open") ||
      typeof m.open_time !== "string" || typeof m.close_time !== "string") return false;
  const start = Date.parse(m.open_time);
  const end = Date.parse(m.close_time);
  return Number.isFinite(start) && Number.isFinite(end) &&
    end - start === CONTRACT_MS && start <= now && now < end;
}

export function selectCurrentMarket<T>(rows: readonly T[] | null | undefined, series: string, now: number, expectedTicker?: string): T | null {
  if (!Array.isArray(rows)) return null;
  const current = (rows as readonly T[]).filter(m => isCurrentMarket(m, series, now));
  if (current.length !== 1) return null;
  const selected = current[0]!;
  if (expectedTicker !== undefined && (selected as Candidate).ticker !== expectedTicker) return null;
  return selected;
}
