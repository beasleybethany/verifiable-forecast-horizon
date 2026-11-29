export const MINUTE_MS = 60_000;
export const MAX_RANGE_MS = 300 * MINUTE_MS;
export function closedMinuteEnd(now: number): number {
  return Math.floor(now / MINUTE_MS) * MINUTE_MS;
}
export function hasFreshClosedCandle(t: number | undefined, now: number): boolean {
  return typeof t === "number" && Number.isSafeInteger(t) && Number.isFinite(now) &&
    t % MINUTE_MS === 0 && t + MINUTE_MS <= now && now - t <= 2 * MINUTE_MS;
}
/** Prefer stale assets; rotate through them rather than allowing a failing asset to monopolize requests. */
export function selectHistoryAsset<T extends { id: string; newest: number }>(assets: readonly T[], now: number): T | undefined {
  const stale = assets.filter(a => !hasFreshClosedCandle(a.newest, now));
  const candidates = stale.length ? stale : assets;
  return candidates.length ? candidates[Math.floor(now / MINUTE_MS) % candidates.length] : undefined;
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
