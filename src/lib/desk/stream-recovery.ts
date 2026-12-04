import type { Tick } from "./normalizeFeed";

/** Bounds repeated connection failures without multiplying delays past thirty seconds. */
export function reconnectDelayMs(attempt: number): number {
  const safe = Number.isSafeInteger(attempt) && attempt >= 0 ? Math.min(attempt, 5) : 5;
  return Math.min(30_000, 1000 * 2 ** safe);
}

/** Only genuine, recent exchange trades reset the connection's retry budget. */
export function isUsableStreamTick(tick: Tick, receivedAt: number, maxAgeMs: number): boolean {
  return Number.isFinite(tick.price) && tick.price > 0 &&
    Number.isFinite(tick.qty) && tick.qty > 0 &&
    Number.isFinite(tick.eventAt) && Number.isFinite(receivedAt) &&
    Number.isFinite(maxAgeMs) && maxAgeMs > 0 &&
    receivedAt >= tick.eventAt && receivedAt - tick.eventAt <= maxAgeMs;
}

/** Detect an open connection that has stopped delivering usable trades. */
export function streamSilent(now: number, openedAt: number, lastUsableAt: number | null, timeoutMs = 45_000): boolean {
  if (![now, openedAt, timeoutMs].every(Number.isFinite) || timeoutMs <= 0) return true;
  const since = lastUsableAt ?? openedAt;
  return !Number.isFinite(since) || since > now || now - since > timeoutMs;
}
