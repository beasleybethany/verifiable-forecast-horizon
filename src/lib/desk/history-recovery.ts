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
  const oldest = Number.isFinite(ranked[0]!.newest) ? ranked[0]!.newest : Number.NEGATIVE_INFINITY;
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

/** For fresh assets, repair the largest actual hole first. Coinbase can omit
 * no-trade minutes indefinitely; repeatedly requesting the earliest tiny gap
 * must not block a multi-day outage. Rotate equal gaps and recover the newest
 * segment first so recent historical windows become evaluable sooner.
 * No synthetic candles, overlaps, or unfinished minutes are requested. */
export function largestMissingClosedRange(stamps: readonly number[], start: number, end: number, now: number): { start: number; end: number } | null {
  if (![start,end].every(t => Number.isSafeInteger(t) && t % MINUTE_MS === 0) || end < start || !Number.isFinite(now)) throw new Error("Invalid closed range");
  const present = new Set(stamps);
  const leaders: {start:number;end:number}[] = [];
  let longest = 0;
  for (let t = start; t < end;) {
    if (present.has(t)) { t += MINUTE_MS; continue; }
    const from = t;
    while (t < end && !present.has(t)) t += MINUTE_MS;
    const length = t - from;
    if (length > longest) { longest = length; leaders.length = 0; }
    if (length === longest) leaders.push({start:from,end:t});
  }
  if (!leaders.length) return null;
  const slot = Math.floor(now / MINUTE_MS);
  const chosen = leaders[((slot % leaders.length) + leaders.length) % leaders.length]!;
  return {start:Math.max(chosen.start,chosen.end-MAX_RANGE_MS),end:chosen.end};
}

export const SHORT_HISTORY_GAP_MS = 5 * MINUTE_MS;
export const EMPTY_HISTORY_RETRY_MS = 15 * MINUTE_MS;
type ClosedRange = {start:number;end:number};

/** An empty optional short-range response is not evidence of a permanent gap.
 * Budget at most one recheck per asset per 15 minutes while recent data is
 * healthy. Larger outages and stale recent data always bypass this budget.
 * This is a local request optimization, not a persisted data or freshness gate. */
export function createEmptyHistoryRetry() {
  const emptyAt = new Map<string,number>();
  const short = (range:ClosedRange) => range.end > range.start && range.end-range.start <= SHORT_HISTORY_GAP_MS;
  return {
    deferUntil(asset:string,range:ClosedRange,fresh:boolean,now:number):number|null {
      const last = emptyAt.get(asset);
      return fresh && short(range) && last !== undefined && now >= last && now-last < EMPTY_HISTORY_RETRY_MS
        ? last + EMPTY_HISTORY_RETRY_MS : null;
    },
    record(asset:string,range:ClosedRange,fresh:boolean,rows:number,now:number) {
      if (fresh && short(range) && rows===0 && Number.isFinite(now)) emptyAt.set(asset,now);
    },
  };
}
