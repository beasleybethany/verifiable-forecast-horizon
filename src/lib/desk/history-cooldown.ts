export const HISTORY_COOLDOWN_KEY = "ingest:coinbase_history:rate_limit";
export const HISTORY_COOLDOWN_MS = 5 * 60_000;
export class ProviderHttpError extends Error {
  constructor(public readonly host: string, public readonly status: number, public readonly retryAfter: string | null) {
    super(`${host} HTTP ${status}`);
  }
}
export function cooldownDeadline(retryAfter: string | null, receivedAt: number): number {
  const minimum = receivedAt + HISTORY_COOLDOWN_MS;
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
