import { pool } from "./pool";

type ProviderJob = { kind: "cb" | "kw" };

/** Limit Coinbase history requests to one in flight and stop the Coinbase
 * batch after a 429. Kalshi remains independently bounded. Do not retry
 * immediately or report deferred requests as successful. */
export async function runIngestionJobs<T extends ProviderJob, R>(jobs: T[], execute: (job: T) => Promise<R>, deferCoinbase?: string): Promise<PromiseSettledResult<R>[]> {
  const indexed = jobs.map((job, i) => ({ job, i }));
  const cb = indexed.filter(({ job }) => job.kind === "cb");
  const kw = indexed.filter(({ job }) => job.kind === "kw");
  let rateLimited = false;
  const [coinbase, kalshi] = await Promise.all([
    pool(cb, 1, async ({ job }) => {
      if (deferCoinbase) throw new Error(deferCoinbase);
      if (rateLimited) throw new Error("Coinbase history deferred after HTTP 429");
      try {
        return await execute(job);
      } catch (error) {
        if (error instanceof Error && /\bHTTP 429\b/.test(error.message)) rateLimited = true;
        throw error;
      }
    }),
    pool(kw, 5, ({ job }) => execute(job)),
  ]);
  const out: PromiseSettledResult<R>[] = new Array(jobs.length);
  cb.forEach(({ i }, index) => { out[i] = coinbase[index]!; });
  kw.forEach(({ i }, index) => { out[i] = kalshi[index]!; });
  return out;
}
