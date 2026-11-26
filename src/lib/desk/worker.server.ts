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
import { shouldDispatchWorkerAlerts } from "./worker-gates";

const LEASE_NAME = "kalshi-desk-minute-worker";
// The current lease schema has no owner token/heartbeat RPC. Use a conservative
// lease longer than the expected HTTP invocation and rely on expiry after crashes.
const LEASE_SECONDS = 180;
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

  // The existing acquire RPC returns boolean and the schema has no owner-token
  // column. Read its expiry and use it as a compare-and-set guard during release.
  // If a successor acquires after expiry, its new expiry prevents this invocation
  // from releasing the successor's lease.
  let acquiredUntil: string | null = null;
  const { data: leaseRow, error: leaseReadError } = await admin
    .from("worker_leases")
    .select("locked_until")
    .eq("name", LEASE_NAME)
    .maybeSingle();
  if (!leaseReadError && leaseRow) acquiredUntil = leaseRow.locked_until;

  const results: TaskResult[] = [];
  const run = async <T>(name: string, fn: () => Promise<T>) => {
    const result = await task(admin, name, trigger, fn);
    results.push(result);
    return result;
  };

  try {
    // Capture due marks first; slower backfill/audit work must never delay checkpoint writes.
    const context: { loaded: Awaited<ReturnType<typeof loadMarkets>> | null; guards: Awaited<ReturnType<typeof loadGuards>> } = { loaded: null, guards: {} };
    let marketLoadComplete = false;
    const checkpoint = await run("checkpoint", async () => {
      const errors: string[] = [];
      // These reads are independent. Run them concurrently so guard loading does not
      // add its database round trips to the checkpoint's time-sensitive market lookup.
      const [loaded, guards] = await Promise.all([
        loadMarkets(Date.now(), errors),
        loadGuards(admin, 0),
      ]);
      context.loaded = loaded;
      if (!loaded.views.length) throw new Error(errors.join("; ") || "No active Kalshi markets were loaded");
      marketLoadComplete = errors.length === 0;
      context.guards = guards;
      const cp = await recordCheckpoints(admin, loaded.views, Date.now(), guards);
      const marketChecks = errors.map((message) => ({ fingerprint: `market_load:${message.split(":")[0]}`, ok: false, category: "market_load", severity: "medium" as const, message, evidence: { at: iso(Date.now()) } }));
      await logChecks(admin, [...cp.checks, ...marketChecks]);
      return { markets: context.loaded.views.length, written: cp.written, qualityRecords: cp.quality, marketErrors: errors };
    });

    const settlement = await run("settle", async () => {
      const settled = await settlePending(admin, Date.now());
      await logChecks(admin, settled.checks);
      return settled;
    });

    const ingestion = await run("ingest", async () => {
      const ingested = await runIngest(admin, Date.now());
      await logChecks(admin, ingested.checks);
      return { candles: ingested.candles, windows: ingested.windows, requests: ingested.requests };
    });

    const minute = new Date(startedAt).getUTCMinutes();
    let auditHealthy = true;
    if (minute % AUDIT_EVERY_MINUTES === 0) {
      const audit = await run("audit", () => runAudit(admin, Date.now()));
      if (!audit.ok) auditHealthy = false;
    }

    let trainingRefreshHealthy = true;
    if (minute % TRAIN_EVERY_MINUTES === 0) {
      const refresh = await run("train_and_refresh_guards", async () => {
        const trained = await runTrain(admin, Date.now());
        context.guards = await loadGuards(admin, 0);
        return trained;
      });
      // Never send alerts using stale guards if a model promotion/rollback may have occurred.
      if (!refresh.ok) trainingRefreshHealthy = false;
    }

    const dispatchAllowed = shouldDispatchWorkerAlerts({
      checkpointOk: checkpoint.ok,
      settlementOk: settlement.ok,
      ingestionOk: ingestion.ok,
      auditOk: auditHealthy,
      trainingRefreshOk: trainingRefreshHealthy,
      marketLoadComplete,
      marketCount: context.loaded?.views.length ?? 0,
    });

    if (dispatchAllowed && context.loaded) {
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
      alertsSkipped: !dispatchAllowed,
    };
  } finally {
    // Conditional release: only shorten the lease if it still has the exact
    // expiry observed immediately after acquisition. A successor's lease has
    // a different expiry, so an expired invocation cannot release it.
    if (acquiredUntil) {
      const { error } = await admin
        .from("worker_leases")
        .update({ locked_until: iso(Date.now()) })
        .eq("name", LEASE_NAME)
        .eq("locked_until", acquiredUntil);
      if (error) console.error("Worker lease release failed; lease will expire automatically", error);
    } else {
      console.warn("Worker lease expiry could not be read; leaving it to expire automatically");
    }
  }
}
