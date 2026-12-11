// Server-only stage execution with durable worker-run logging.
import { asJson, iso, type Admin } from "./server/admin";

/** Only pass deliberately projected, non-secret evidence from the stage. */
export class WorkerStageFailure extends Error {
  constructor(message:string, public readonly evidence:unknown) { super(message); }
}

export type TaskResult = { task: string; ok: boolean; durationMs: number; result?: unknown; error?: string };

export async function runWorkerTask<T>(admin: Admin, name: string, trigger: string, run: () => Promise<T>): Promise<TaskResult> {
  const started = Date.now();
  const { data: row, error: insertError } = await admin
    .from("worker_runs")
    .insert({ task: name, trigger, started_at: iso(started), ok: null })
    .select("id")
    .abortSignal(AbortSignal.timeout(4000)).single();
  if (insertError || !row) throw new Error(`worker run start (${name}): ${insertError?.message ?? "no row returned"}`);

  try {
    const result = await run();
    const finished = Date.now();
    const { data: finishedRow, error } = await admin.from("worker_runs").update({
      finished_at: iso(finished), ok: true,
      steps: asJson({ durationMs: finished - started, result }),
    }).eq("id", row.id).is("finished_at", null).select("id").abortSignal(AbortSignal.timeout(4000)).maybeSingle();
    if (error) throw new Error(`worker run finish (${name}): ${error.message}`);
    if (!finishedRow) throw new Error(`worker run (${name}) was already closed`);
    return { task: name, ok: true, durationMs: finished - started, result };
  } catch (cause) {
    const finished = Date.now();
    const message = cause instanceof Error ? cause.message : String(cause);
    const evidence = cause instanceof WorkerStageFailure ? {result:cause.evidence} : {};
    const { error: logError } = await admin.from("worker_runs").update({
      finished_at: iso(finished), ok: false, error: message.slice(0, 1000),
      steps: asJson({ durationMs: finished - started, ...evidence }),
    }).eq("id", row.id).is("finished_at", null).select("id").abortSignal(AbortSignal.timeout(4000)).maybeSingle();
    if (logError) {
      // Without durable failure telemetry, abort the invocation; the worker finally
      // block releases the lease and the authenticated route reports failure.
      throw new Error(`worker run failure log (${name}): ${logError.message}`, { cause });
    }
    return { task: name, ok: false, durationMs: finished - started, error: message, ...evidence };
  }
}

