export const HISTORY_COOLDOWN_KEY = "ingest:coinbase_history:rate_limit";
export const HISTORY_COOLDOWN_MS = 5 * 60_000;
export const HISTORY_COOLDOWN_STEPS = [5, 10, 20, 40].map(minutes => minutes * 60_000);
const SAFE_HEADERS = ["retry-after", "date", "ratelimit-limit", "ratelimit-remaining", "ratelimit-reset", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset"];
/** Persist only explicitly allowlisted noncredential rate-limit metadata. */
export function rateLimitHeaders(headers: Pick<Headers, "get">): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of SAFE_HEADERS) {
    const value = headers.get(name);
    if (value != null && value.length <= 128 && /^[\x20-\x7e]+$/.test(value)) out[name] = value;
  }
  return out;
}
export class ProviderHttpError extends Error {
  constructor(public readonly host: string, public readonly status: number, public readonly retryAfter: string | null, public readonly responseHeaders: Record<string, string> = {}) {
    super(`${host} HTTP ${status}`);
  }
}
export function cooldownDeadline(retryAfter: string | null, receivedAt: number, streak = 1, jitter = 0): number {
  const index = Math.min(3, Math.max(0, Number.isSafeInteger(streak) ? streak - 1 : 0));
  const delay = HISTORY_COOLDOWN_STEPS[index]!;
  const boundedJitter = Math.max(0, Math.min(1, Number.isFinite(jitter) ? jitter : 0));
  const minimum = receivedAt + delay + Math.floor(Math.min(30_000, delay / 10) * boundedJitter);
  const raw = retryAfter?.trim() ?? "";
  const deadline = /^\d+$/.test(raw) ? receivedAt + Number(raw) * 1000 : raw ? Date.parse(raw) : NaN;
  return Number.isSafeInteger(deadline) ? Math.max(minimum, deadline) : minimum;
}
export function persistedCooldown(row: { status: string; last_seen: string; evidence: unknown } | null): number {
  if (!row || row.status !== "open") return 0;
  const evidence = row.evidence;
  const until = evidence && typeof evidence === "object" && "until" in evidence ? evidence.until : null;
  if (typeof until === "number" && Number.isSafeInteger(until) && until > 0) return until;
  const last = Date.parse(row.last_seen);
  if (!Number.isFinite(last)) throw new Error("Invalid persisted cooldown timestamp");
  return last + HISTORY_COOLDOWN_MS;
}

/** An expired open cooldown still carries its failure streak until real recovery. */
export function nextFailureStreak(row: { status: string; evidence: unknown } | null): number {
  if (!row || row.status !== "open") return 1;
  const e = row.evidence;
  const prior = e && typeof e === "object" && "failureStreak" in e ? e.failureStreak : null;
  return Math.min(4, (typeof prior === "number" && Number.isSafeInteger(prior) && prior >= 1 ? prior : 1) + 1);
}

/** A partially successful batch is not proof of provider recovery. */
export function canResolveHistoryCooldown(results: readonly PromiseSettledResult<number>[]): boolean {
  return results.every(r => r.status === "fulfilled") && results.some(r => r.status === "fulfilled" && r.value > 0);
}
