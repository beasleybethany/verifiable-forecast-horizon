export const MINUTE_MS = 60_000;
export const MAX_RANGE_MS = 300 * MINUTE_MS;
export function closedMinuteEnd(now: number): number {
  return Math.floor(now / MINUTE_MS) * MINUTE_MS;
}
export function hasFreshClosedCandle(t: number | undefined, now: number): boolean {
  return typeof t === "number" && Number.isSafeInteger(t) && Number.isFinite(now) &&
    t % MINUTE_MS === 0 && t + MINUTE_MS <= now && now - t <= 2 * MINUTE_MS;
}
/** Prefer the most-stale asset (oldest newest candle). When several share the
 * same lag, rotate by minute so a single failing series cannot monopolize forever. */
export function selectHistoryAsset<T extends { id: string; newest: number }>(assets: readonly T[], now: number): T | undefined {
  if (!assets.length || !Number.isFinite(now)) return undefined;
  const stale = assets.filter(a => !hasFreshClosedCandle(a.newest, now));
  const candidates = stale.length ? stale : [...assets];
  if (!candidates.length) return undefined;
  const ranked = [...candidates].sort((a, b) => {
    const an = Number.isFinite(a.newest) ? a.newest : Number.NEGATIVE_INFINITY;
    const bn = Number.isFinite(b.newest) ? b.newest : Number.NEGATIVE_INFINITY;
    if (an !== bn) return an - bn; // oldest newest first
    return a.id.localeCompare(b.id);
  });
  // Among equally stale leaders, rotate so one broken provider path cannot starve the rest.
  const oldest = ranked[0]!.newest;
  const leaders = ranked.filter(a => (Number.isFinite(a.newest) ? a.newest : Number.NEGATIVE_INFINITY) === oldest);
  return leaders[Math.floor(now / MINUTE_MS) % leaders.length];
}
/** Return only the first contiguous missing run, at most 300 already-closed minutes. */
export function missingClosedRange(stamps: readonly number[], start: number, end: number): { start: number; end: number } | null {
  if (![start,end].every(t => Number.isSafeInteger(t) && t % MINUTE_MS === 0) || end < start) throw new Error("Invalid closed range");
  const present = new Set(stamps);
  for (let t = start; t < end; t += MINUTE_MS) {
    if (present.has(t)) continue;
    let until = t + MINUTE_MS;
    while (until < end && until - t < MAX_RANGE_MS && !present.has(until)) until += MINUTE_MS;
    return {start:t,end:until};
  }
  return null;
}

/** One request at most. Recover the newest closed suffix before older holes
 * only when freshness is lost. Never include a stored minute or unfinished
 * minute; the caller supplies the exclusive closed-minute boundary. */
export function recoveryRange(stamps: readonly number[], start: number, end: number, prioritizeRecent: boolean): { start: number; end: number } | null {
  if (![start,end].every(t => Number.isSafeInteger(t) && t % MINUTE_MS === 0) || end < start) throw new Error("Invalid closed range");
  if (prioritizeRecent && end > start) {
    const present = new Set(stamps);
    let from = end;
    while (from > start && end - from < MAX_RANGE_MS && !present.has(from - MINUTE_MS)) from -= MINUTE_MS;
    if (from < end) return { start: from, end };
  }
  return missingClosedRange(stamps, start, end);
}

/** Missing recent suffix for one asset, using Coinbase-only persisted bounds.
 * The latest closed candle is due each minute even if the prior one is still
 * inside the freshness tolerance. Never request an unfinished candle. */
export function recentHistoryRange(newest: number, now: number): {start:number;end:number} | null {
  if (!Number.isFinite(now)) throw new Error("Invalid recovery clock");
  const end=closedMinuteEnd(now);
  if (Number.isFinite(newest) && (!Number.isSafeInteger(newest) || newest % MINUTE_MS !== 0 || newest >= end)) {
    throw new Error("Invalid persisted candle bound");
  }
  const start=Number.isFinite(newest) ? Math.max(end-MAX_RANGE_MS,newest+MINUTE_MS) : end-MAX_RANGE_MS;
  return start<end ? {start,end} : null;
}
