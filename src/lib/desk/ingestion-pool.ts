import { pool } from "./pool";

type ProviderJob = { kind: "cb" | "kw" | "kr" };

/** Message used when a Coinbase history job is skipped without being sent.
 * Callers must treat this as a skip, never as a failed provider request. */
export const CB_DEFERRED_AFTER_429 = "Coinbase history deferred after HTTP 429";

/** True when a Coinbase job was skipped by the cooldown scheduler instead of being
 * sent and failing. Callers must not record this as a failed provider request. */
export function isDeferredCoinbaseSkip(
  kind: "cb" | "kw" | "kr",
  rejectionMessage: string,
  deferCoinbase?: string,
): boolean {
  if (kind !== "cb") return false;
  if (rejectionMessage === CB_DEFERRED_AFTER_429) return true;
  return deferCoinbase != null && rejectionMessage === deferCoinbase;
}

/** Limit Coinbase history requests to one in flight and stop the Coinbase
 * batch after a 429. Kalshi remains independently bounded. Do not retry
 * immediately or report deferred requests as successful. */
export async function runIngestionJobs<T extends ProviderJob, R>(jobs: T[], execute: (job: T) => Promise<R>, deferCoinbase?: string): Promise<PromiseSettledResult<R>[]> {
  const indexed = jobs.map((job, i) => ({ job, i }));
  const cb = indexed.filter(({ job }) => job.kind === "cb");
  const kw = indexed.filter(({ job }) => job.kind === "kw");
  const kr = indexed.filter(({ job }) => job.kind === "kr");
  let rateLimited = false;
  const [coinbase, kalshi, kraken] = await Promise.all([
    pool(cb, 1, async ({ job }) => {
      if (deferCoinbase) throw new Error(deferCoinbase);
      if (rateLimited) throw new Error(CB_DEFERRED_AFTER_429);
      try {
        return await execute(job);
      } catch (error) {
        if (error instanceof Error && /\bHTTP 429\b/.test(error.message)) rateLimited = true;
        throw error;
      }
    }),
    pool(kw, 5, ({ job }) => execute(job)),
    pool(kr, 1, ({ job }) => execute(job)),
  ]);
  const out: PromiseSettledResult<R>[] = new Array(jobs.length);
  cb.forEach(({ i }, index) => { out[i] = coinbase[index]!; });
  kw.forEach(({ i }, index) => { out[i] = kalshi[index]!; });
  kr.forEach(({ i }, index) => { out[i] = kraken[index]!; });
  return out;
}
