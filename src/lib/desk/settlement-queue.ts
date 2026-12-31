// Two bounded lanes: recent results must never wait behind historic rows which
// are intentionally left ungraded (e.g. settlement ties). Rotate older hours
// without editing their records or increasing the provider's ticker budget.
const HOUR = 3_600_000;
const ROTATION_STEP = 300_000;
const DAY = 24 * HOUR;

export function settlementHistoryRange(now: number, oldest: number | null): { start: number; end: number } | null {
  const cutoff = now - HOUR;
  if (oldest === null || !Number.isFinite(oldest) || oldest >= cutoff) return null;
  const first = Math.floor(oldest / HOUR);
  const last = Math.ceil(cutoff / HOUR) - 1;
  // A long backlog needs a stable modulus: increasing the number of hours
  // every hour can systematically skip an old hour despite repeated ticks.
  // Keep the rotation size fixed through the UTC day, including hours that
  // become eligible later today. If that slot is not eligible yet, use the
  // newest eligible hour. Short same-day queues retain their compact sweep.
  const dayStart = Math.floor(now / DAY) * DAY;
  const dayLast = Math.ceil((dayStart + DAY - HOUR) / HOUR) - 1;
  const rotationLast = oldest < dayStart ? dayLast : last;
  const count = rotationLast - first + 1;
  const slot = ((Math.floor(now / ROTATION_STEP) % count) + count) % count;
  const start = Math.min(first + slot, last) * HOUR;
  return { start, end: Math.min(start + HOUR, cutoff) };
}

export function settlementTickerBatch<T extends { ticker: string }>(recent: T[], historical: T[]): string[] {
  const recentTickers = [...new Set(recent.map(r => r.ticker))];
  const historicTickers = [...new Set(historical.map(r => r.ticker))];
  // Reserve up to half the existing 40-ticker request for each lane, using
  // spare slots when one lane has fewer candidates.
  return [...new Set([...recentTickers.slice(0, 20), ...historicTickers.slice(0, 20),
    ...recentTickers.slice(20), ...historicTickers.slice(20)])].slice(0, 40);
}
