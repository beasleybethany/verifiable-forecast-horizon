// Server-only orchestration for the unattended research pipeline.
// Every stage is recorded independently so partial failures remain visible.
import { loadMarkets } from "./markets.server";
import { loadGuards } from "./guards.server";
import { recordCheckpoints } from "./checkpoint.server";
import { settlePending } from "./settle.server";
import { runIngest } from "./ingest.server";
import { runAudit } from "./audit.server";
import { runTrain } from "./train.server";
import { maybeDispatchTelegramAlerts } from "./telegram.server";
import { getAdmin, asJson, iso, logChecks, type Admin } from "./server/admin";

const LEASE_NAME = "kalshi-desk-minute-worker";
const LEASE_SECONDS = 55;
const AUDIT_EVERY_MINUTES = 5;
const TRAIN_EVERY_MINUTES = 5;

type TaskResult = { task: string; ok: boolean; durationMs: number; result?: unknown; error?: string };

async function task<T>(admin: Admin, name: string, trigger: string, run: () => Promise<T>): Promise<TaskResult> {
  const started = Date.now();
  const { data: row, error: insertError } = await admin
    .from("worker_runs")
    .insert({ task: name, trigger, started_at: iso(started), ok: null })
    .select("id")
    .single();
  if (insertError || !row) throw new Error(`worker run start (${name}): ${insertError?.message ?? "no row returned"}`);

  try {
    const result = await run();
    const finished = Date.now();
    const { error } = await admin.from("worker_runs").update({
      finished_at: iso(finished), ok: true,
      steps: asJson({ durationMs: finished - started, result }),
    }).eq("id", row.id);
    if (error) throw new Error(`worker run finish (${name}): ${error.message}`);
    return { task: name, ok: true, durationMs: finished - started, result };
  } catch (cause) {
    const finished = Date.now();
    const message = cause instanceof Error ? cause.message : String(cause);
    await admin.from("worker_runs").update({
      finished_at: iso(finished), ok: false, error: message.slice(0, 1000),
      steps: asJson({ durationMs: finished - started }),
    }).eq("id", row.id);
    return { task: name, ok: false, durationMs: finished - started, error: message };
  }
}

/** Called only by the authenticated cron route; it never places or modifies orders. */
export async function runDeskWorker(trigger = "cron") {
  const admin = await getAdmin();
  const startedAt = Date.now();
  const { data: acquired, error: leaseError } = await admin.rpc("acquire_worker_lease", {
    p_name: LEASE_NAME,
    p_ttl_seconds: LEASE_SECONDS,
  });
  if (leaseError) throw new Error(`worker lease: ${leaseError.message}`);
  if (!acquired) return { status: "busy" as const, startedAt, tasks: [] as TaskResult[] };

  const results: TaskResult[] = [];
  const run = async <T>(name: string, fn: () => Promise<T>) => {
    const result = await task(admin, name, trigger, fn);
    results.push(result);
    return result;
  };

  try {
    // Capture due marks first; slower backfill/audit work must never delay checkpoint writes.
    const context: { loaded: Awaited<ReturnType<typeof loadMarkets>> | null; guards: Awaited<ReturnType<typeof loadGuards>> } = { loaded: null, guards: {} };
    await run("checkpoint", async () => {
      const errors: string[] = [];
      context.loaded = await loadMarkets(Date.now(), errors);
      if (!context.loaded.views.length) throw new Error(errors.join("; ") || "No active Kalshi markets were loaded");
      context.guards = await loadGuards(admin, 0);
      const cp = await recordCheckpoints(admin, context.loaded.views, Date.now(), context.guards);
      const marketChecks = errors.map((message) => ({ fingerprint: `market_load:${message.split(":")[0]}`, ok: false, category: "market_load", severity: "medium" as const, message, evidence: { at: iso(Date.now()) } }));
      await logChecks(admin, [...cp.checks, ...marketChecks]);
      return { markets: context.loaded.views.length, written: cp.written, qualityRecords: cp.quality, marketErrors: errors };
    });

    await run("settle", async () => {
      const settled = await settlePending(admin, Date.now());
      await logChecks(admin, settled.checks);
      return settled;
    });

    await run("ingest", async () => {
      const ingested = await runIngest(admin, Date.now());
      await logChecks(admin, ingested.checks);
      return { candles: ingested.candles, windows: ingested.windows, requests: ingested.requests };
    });

    const minute = new Date().getUTCMinutes();
    if (minute % AUDIT_EVERY_MINUTES === 0) {
      await run("audit", () => runAudit(admin, Date.now()));
    }

    if (minute % TRAIN_EVERY_MINUTES === 0) {
      await run("train", () => runTrain(admin, Date.now()));
      // Refresh guards after a possible model promotion/rejection before dispatching alerts.
      context.guards = await loadGuards(admin, 0);
    }

    if (context.loaded) {
      await run("telegram", async () => {
        await maybeDispatchTelegramAlerts(admin, context.loaded!.views, context.guards, Date.now());
        return { evaluatedMarkets: context.loaded!.views.length };
      });
    }

    const failed = results.filter((r) => !r.ok);
    return {
      status: failed.length ? "partial" as const : "ok" as const,
      startedAt,
      finishedAt: Date.now(),
      durationMs: Date.now() - startedAt,
      tasks: results,
      failedTasks: failed.map((r) => r.task),
    };
  } finally {
    // Lease expiry is the crash-recovery fallback; release promptly after normal completion.
    await admin.from("worker_leases").update({ locked_until: iso(Date.now()) }).eq("name", LEASE_NAME);
  }
}
