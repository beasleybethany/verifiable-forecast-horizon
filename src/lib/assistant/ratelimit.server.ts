// Best-effort per-IP limit so the public assistant can't be used to drain the AI provider quota.
const hits = new Map<string, number[]>();
export function allowRequest(ip: string, limit = 10, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) { hits.set(ip, recent); return false; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}
