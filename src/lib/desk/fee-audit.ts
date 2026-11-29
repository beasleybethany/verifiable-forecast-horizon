// A series audit is an independent veto, never a substitute for contract-specific evidence.
export const FEE_AUDIT_MAX_AGE_MS = 10 * 60_000; // Two documented five-minute audit intervals.

const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export function readFeeAudit(row: unknown, now: number): { fees: Record<string, boolean>; expiresAt: number | null } {
  const unavailable = { fees: {}, expiresAt: null };
  if (!object(row) || row["ok"] !== true || !Number.isFinite(now)) return unavailable;
  const startedAt = row["started_at"];
  const finishedAt = row["finished_at"];
  if (typeof startedAt !== "string" || typeof finishedAt !== "string") return unavailable;
  const started = Date.parse(startedAt);
  const finished = Date.parse(finishedAt);
  if (!Number.isFinite(started) || !Number.isFinite(finished) || started > finished || finished > now ||
      now - started >= FEE_AUDIT_MAX_AGE_MS) return unavailable;
  const steps = row["steps"];
  if (!object(steps) || !object(steps["result"]) || !object(steps["result"]["fees"])) return unavailable;
  const result = steps["result"];
  const flags = result["fees"] as Record<string, unknown>;
  const failing = result["failing"];
  if (!Array.isArray(failing) || !failing.every((item) => typeof item === "string")) return unavailable;
  const fees = Object.fromEntries(Object.entries(flags).map(([asset, value]) =>
    [asset, value === true && !failing.includes(`fee_schedule:${asset}`)]));
  return { fees, expiresAt: started + FEE_AUDIT_MAX_AGE_MS };
}
