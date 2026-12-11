import { iso, type Admin } from "./server/admin";

/** Called only after acquiring the worker lease. Repair abandoned telemetry,
 * not market records or order state. A conditional update preserves runs that
 * finished while recovery was reading them. */
export async function recoverInterruptedRuns(admin: Admin, now: number, leaseMs: number): Promise<number> {
  const cutoff = iso(now - leaseMs);
  const signal = AbortSignal.timeout(4000);
  const read = await admin.from("worker_runs").select("id")
    .is("finished_at", null).is("ok", null).lt("started_at", cutoff)
    .order("started_at", { ascending: true }).limit(20).abortSignal(signal);
  if (read.error || !read.data) throw new Error("Interrupted worker-run lookup unavailable");
  if (!read.data.length) return 0;
  const repaired = await admin.from("worker_runs").update({
    ok: false, finished_at: iso(now), error: "Interrupted worker run: lease expired before completion",
  }).in("id", read.data.map(row => row.id)).is("finished_at", null).is("ok", null).select("id").abortSignal(AbortSignal.timeout(4000));
  if (repaired.error || !repaired.data) throw new Error("Interrupted worker-run recovery unavailable");
  return repaired.data.length;
}
