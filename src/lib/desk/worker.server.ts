// Server-only orchestration for the unattended research pipeline.
// Every stage is recorded independently so partial failures remain visible.
import { loadMarkets, type MarketSnapshot } from "./markets.server";
import { loadGuards } from "./guards.server";
import { ASSETS } from "./assets";
import { captureGraceMs, preciseCheckpointRejection, paperSchedule, PAPER_ENTRY_MINUTE } from "./paper-schedule";
import { recordCheckpoints } from "./checkpoint.server";
import { MARKS } from "./forecast";
import { minuteBucket } from "./minute-signals";
import { settlePending } from "./settle.server";
import { runIngest } from "./ingest.server";
import { createIngestTiming } from "./ingest-timing";
import { historyPlan, repairSettledHistory } from "./settled-history.server";
import { runAudit } from "./audit.server";
import { runTrain } from "./train.server";
import { maybeDispatchTelegramAlerts } from "./telegram.server";
import { getAdmin, iso, logChecks, type Admin } from "./server/admin";
import { runWorkerTask, WorkerStageFailure, type TaskResult } from "./worker-task.server";
import { hasBlockingFailedChecks, hasFailedChecks, shouldDispatchWorkerAlerts } from "./worker-gates";
import { monitorProtectionPlans } from "./protection.server";
import { recoverInterruptedRuns } from "./worker-recovery.server";

const CRYPTO_FEE_SCOPE = ASSETS.filter(a => a.kind === "crypto").map(a => a.id);
const LEASE_NAME = "kalshi-desk-minute-worker";
// Owner-token fencing prevents stale invocations from releasing successor leases.
// There is no renewal RPC yet, so keep the TTL longer than expected execution time.
const LEASE_SECONDS = 180;
const AUDIT_EVERY_MINUTES = 5;
const TRAIN_EVERY_MINUTES = 5;

type ReceiptConfirmationReason = "confirmed" | "timely_fallback" | "not_prediction_mark" |
  "lookup_error" | "lookup_aborted" | "lookup_rejected" | "lookup_no_data" |
  "receipt_count_mismatch" | "invalid_receipt" | "validation_exception";
type ReceiptConfirmation = {
  reason: ReceiptConfirmationReason;
  confirmed: number;
  expected: number | null;
  returned: number | null;
  validated: number;
  lookupMs: number | null;
  errorCode?: string;
};

// The ordinary worker also records missing earlier marks. Do not suppress it
// just because the newest mark exists: prove every due record is durable.
// Record bounded diagnostic metadata, not row values or DB/provider bodies.
async function confirmCapture(admin: Admin, startedAt: number): Promise<ReceiptConfirmation> {
  const scheduled = minuteBucket(startedAt);
  const windowStart = Math.floor(scheduled / 900_000) * 900_000;
  const minute = (scheduled - windowStart) / 60_000;
  if (!MARKS.some(mark => mark === minute) || startedAt - scheduled <= captureGraceMs(false)) {
    return { reason: MARKS.some(mark => mark === minute) ? "timely_fallback" : "not_prediction_mark",
      confirmed: 0, expected: null, returned: null, validated: 0, lookupMs: null };
  }
  const due = [...MARKS, PAPER_ENTRY_MINUTE].filter(mark => mark <= minute);
  const crypto = ASSETS.filter(asset => asset.kind === "crypto");
  const expected = due.length * crypto.length;
  const lookupStarted = performance.now();
  let signal: AbortSignal | undefined;
  let lookupMs: number | null = null;
  let returned: number | null = null;
  let validated = 0;
  const report = (reason: ReceiptConfirmationReason, error?: unknown): ReceiptConfirmation => {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    return {reason, confirmed: reason === "confirmed" ? expected : 0, expected, returned, validated,
      lookupMs: lookupMs ?? Math.max(0, Math.round(performance.now() - lookupStarted)),
      ...(typeof code === "string" && /^[a-z0-9_]{1,32}$/i.test(code) ? {errorCode:code} : {})};
  };
  try {
    signal = AbortSignal.timeout(1500);
    const { data, error } = await admin.from("records")
      .select("asset,ticker,kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256")
      .eq("window_start", iso(windowStart)).in("kind", ["prediction", "paper"])
      .lte("minute", minute).limit(expected + 1).abortSignal(signal);
    lookupMs = Math.max(0, Math.round(performance.now() - lookupStarted));
    if (error) return report(signal.aborted ? "lookup_aborted" : "lookup_error", error);
    if (!data) return report(signal.aborted ? "lookup_aborted" : "lookup_no_data");
    returned = data.length;
    if (data.length !== expected) return report("receipt_count_mismatch");
    const seen = new Set<string>();
    const tickers = new Map<string, string>();
    for (const row of data) {
      const asset = crypto.find(a => a.id === row.asset);
      const captured = Date.parse(row.captured_at);
      const dueAt = windowStart + row.minute * 60_000;
      const key = row.asset + ":" + row.minute;
      if (!asset || !due.includes(row.minute) || seen.has(key) ||
          row.kind !== (row.minute === PAPER_ENTRY_MINUTE ? "paper" : "prediction") ||
          Date.parse(row.window_start) !== windowStart || Date.parse(row.window_end) !== windowStart + 900_000 ||
          Date.parse(row.scheduled_at) !== dueAt || !Number.isFinite(captured) || captured < dueAt || captured > startedAt ||
          !row.ticker.startsWith(asset.series + "-") || row.ticker.length <= asset.series.length + 1 ||
          (tickers.has(row.asset) && tickers.get(row.asset) !== row.ticker) ||
          !row.rules_sha256 || !/^[a-f0-9]{64}$/i.test(row.rules_sha256) ||
          row.reference === null || !Number.isFinite(row.reference) || row.reference <= 0 ||
          (row.minute === minute && (row.missed !== false || captured - dueAt > captureGraceMs(false)))) return report("invalid_receipt");
      seen.add(key);
      tickers.set(row.asset, row.ticker);
      validated = seen.size;
    }
    return report(seen.size === expected ? "confirmed" : "invalid_receipt");
  } catch (error) {
    // A failed/slow receipt lookup is not proof of capture; retain normal recovery.
    return report(returned !== null ? "validation_exception" : signal?.aborted ? "lookup_aborted" : "lookup_rejected", error);
  }
}

/** Scheduled research defaults to paper scope. Legacy full scope is not exposed by HTTP routes. */
export async function runDeskWorker(trigger = "cron", scope: "full" | "spot" | "paper" | "precise" = "paper", targetAt?: number) {
  const startedAt = Date.now();
  const precise = scope === "precise";
  const entryRejection = precise ? preciseCheckpointRejection(targetAt ?? NaN, startedAt) : null;
  if (entryRejection) {
    return { status: "missed" as const, scope, startedAt, tasks: [] as TaskResult[], preciseTiming: entryRejection };
  }
  const admin = await getAdmin();
  const { data: ownerToken, error: leaseError } = await admin.rpc("acquire_worker_lease", {
    p_name: LEASE_NAME,
    p_ttl_seconds: LEASE_SECONDS,
  }).abortSignal(AbortSignal.timeout(4000));
  if (leaseError) throw new Error(`worker lease: ${leaseError.message}`);
  if (!ownerToken) return { status: "busy" as const, startedAt, tasks: [] as TaskResult[] };

  const results: TaskResult[] = [];
  const run = async <T>(name: string, fn: () => Promise<T>) => {
    // Leave time for the final lease release; never start another stage near expiry.
    if (Date.now() - startedAt >= (LEASE_SECONDS - 30) * 1000) throw new Error("Worker lease budget exhausted before " + name);
    const result = await runWorkerTask(admin, name, trigger, fn);
    results.push(result);
    return result;
  };

  try {
    if (scope === "paper" || precise) {
      const plan = paperSchedule(startedAt);
      const benchmarkSnapshots = !precise && plan.favorite && process.env["PAPER_MARKET_FAVORITE"] === "on"
        ? new Map<string,MarketSnapshot>() : undefined;
      if (precise || plan.capture) await run("paper_checkpoint", async () => {
        const captureRejection = precise ? preciseCheckpointRejection(targetAt ?? NaN, Date.now()) : null;
        if (captureRejection) throw new WorkerStageFailure("Precise run started after the checkpoint grace period", {
          preciseTiming: { ...captureRejection, phase: "before_capture", workerStartedAt: startedAt },
        });
        const receiptConfirmation = precise ? undefined : await confirmCapture(admin, startedAt);
        const receiptEvidence = receiptConfirmation ? {receiptConfirmation} : {};
        if (receiptConfirmation?.confirmed) return { markets: CRYPTO_FEE_SCOPE.length, written: 0, marketErrors: [], alreadyCaptured: true, confirmed: receiptConfirmation.confirmed, ...receiptEvidence };
        const errors: string[] = [];
        try {
          const [loaded, guards] = await Promise.all([loadMarkets(Date.now(), errors, "crypto",
            benchmarkSnapshots ? (series,snapshot)=>benchmarkSnapshots.set(series,snapshot) : undefined), loadGuards(admin, 0, undefined, CRYPTO_FEE_SCOPE)]);
          if (!loaded.views.length) {
            const message = errors.join("; ") || "No active Kalshi crypto contracts";
            if (receiptConfirmation) throw new WorkerStageFailure(message, { markets: 0, written: 0, marketErrorCount: errors.length, ...receiptEvidence });
            throw new Error(message);
          }
          const cp = await recordCheckpoints(admin, loaded.views, Date.now(), guards, undefined, true, targetAt);
          await logChecks(admin, cp.checks);
          const evidence = { markets: loaded.views.length, written: cp.written, marketErrors: errors, ...receiptEvidence };
          if (errors.length || hasBlockingFailedChecks(cp.checks)) throw new WorkerStageFailure("Paper capture incomplete; unusable contracts were not entered", evidence);
          return evidence;
        } catch (cause) {
          if (!receiptConfirmation || cause instanceof WorkerStageFailure) throw cause;
          // Keep the existing task failure; attach only the bounded receipt diagnosis.
          throw new WorkerStageFailure(cause instanceof Error ? cause.message : String(cause), receiptEvidence);
        }
      });
      if (!precise && plan.settle) await run("paper_settle", async () => {
        const settled = await settlePending(admin, Date.now());
        await logChecks(admin, settled.checks);
        if (hasBlockingFailedChecks(settled.checks)) throw new Error("Official settlement did not pass integrity checks");
        return settled;
      });
      if (scope === "paper" && (plan.favorite || plan.settle) && process.env["PAPER_MARKET_FAVORITE"] === "on") {
        const { captureMarketFavorites, settleMarketFavorites } = await import("./market-favorite.server");
        // Separate receipts and independent persistence; never send to an execution path.
        if (plan.favorite) await run("paper_favorite_capture", () => captureMarketFavorites(admin, startedAt, benchmarkSnapshots));
        if (plan.settle) await run("paper_favorite_settle", () => settleMarketFavorites(admin, Date.now()));
      }
    }
    if (precise) {
      const failedTasks = results.filter(r => !r.ok).map(r => r.task);
      return { status: failedTasks.length ? "partial" as const : "ok" as const, scope, startedAt,
        finishedAt: Date.now(), tasks: results, failedTasks, alertsSkipped: true, protectiveExitsSkipped: true };
    }
    if (scope === "spot" || scope === "paper") {
      const spot = await run("spot_ingest", async () => {
        const timing = createIngestTiming();
        try {
          const { candles, health, checks } = await runIngest(admin, Date.now(), "spot", undefined, timing);
          await timing.measure("database", () => logChecks(admin, checks));
          const evidence = { candles, health, timing: timing.snapshot() };
          if (!health.healthy || hasFailedChecks(checks)) {
            throw new WorkerStageFailure("Spot candle ingestion did not pass freshness and integrity checks", evidence);
          }
          return evidence;
        } catch (cause) {
          if (cause instanceof WorkerStageFailure) throw cause;
          // Preserve the existing error message while retaining only numeric
          // timing evidence; the worker receipt is still failed and durable.
          throw new WorkerStageFailure(cause instanceof Error ? cause.message : String(cause), { timing: timing.snapshot() });
        }
      });
      // Try bounded official history only after fresh prices, in the safe
      // minute-13 slot. No full worker, model promotion or order execution.
      if (scope === "paper" && spot.ok && historyPlan(startedAt, Date.now())) {
        await run("paper_history", () => repairSettledHistory(admin, startedAt));
      }
      if (scope === "paper" && process.env["TELEGRAM_ALERTS_ENABLED"] === "on") {
        // Notification failures cannot overwrite successful paper capture receipts.
        // The precision path returned above; keep extra work out of it.
        try {
          const { runPaperPhoneAlerts } = await import("@/lib/alerts/worker-alerts.server");
          await run("paper_phone_alerts", async () => {
            const outcome=await runPaperPhoneAlerts(admin,startedAt,results.every(r=>r.ok));
            if(["provider_rejected","delivery_unknown","ledger_unavailable"].includes(outcome.status))throw new WorkerStageFailure("Phone alert delivery not verified",outcome);
            return outcome;
          });
        } catch { /* Alert delivery is independent; never claim success or interfere with core data. */ }
      }
      return {
        status: results.some(r => !r.ok) ? "partial" as const : "ok" as const,
        scope,
        startedAt,
        finishedAt: Date.now(),
        tasks: results,
        failedTasks: results.filter(r => !r.ok).map(r => r.task),
        alertsSkipped: !results.some(r=>r.task==="paper_phone_alerts"&&r.ok),
        protectiveExitsSkipped: true,
      };
    }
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
      const cp = await recordCheckpoints(admin, loaded.views, Date.now(), guards, minuteBucket(startedAt));
      const marketChecks = errors.map((message) => ({ fingerprint: `market_load:${message.split(":")[0]}`, ok: false, category: "market_load", severity: "medium" as const, message, evidence: { at: iso(Date.now()) } }));
      await logChecks(admin, [...cp.checks, ...marketChecks]);
      if (hasBlockingFailedChecks(cp.checks)) {
        throw new Error("One or more Kalshi contract mappings failed verification; checkpoint stage is blocked and alert evaluation is disabled");
      }
      return { markets: context.loaded.views.length, written: cp.written, qualityRecords: cp.quality, marketErrors: errors, minuteSignals: cp.minuteSignals };
    });


    const ingestion = await run("ingest", async () => {
      const ingested = await runIngest(admin, Date.now());
      await logChecks(admin, ingested.checks);
      const evidence={candles:ingested.candles,windows:ingested.windows,requests:ingested.requests,health:ingested.health};
      if (hasFailedChecks(ingested.checks) || !ingested.health.healthy) {
        throw new WorkerStageFailure("Market-data ingestion unhealthy: "+ingested.health.status+"; alert evaluation is disabled",evidence);
      }
      return evidence;
    });

    const settlement = await run("settle", async () => {
      const settled = await settlePending(admin, Date.now());
      await logChecks(admin, settled.checks);
      if (hasBlockingFailedChecks(settled.checks)) {
        throw new Error("Blocking official-settlement integrity check failed; alert evaluation is disabled");
      }
      return settled;
    });

    const recovery = await run("recover_interrupted", async () => ({ repaired: await recoverInterruptedRuns(admin, Date.now(), LEASE_SECONDS * 1000) }));

    let protectiveExitsHealthy = true;
    const protection = await run("protective_exits", async () => {
      const result = await monitorProtectionPlans(admin, Date.now());
      if (result.errors.length) {
        throw new WorkerStageFailure("One or more protective exits could not be evaluated", result);
      }
      return result;
    });
    if (!protection.ok) protectiveExitsHealthy = false;

    const minute = new Date(startedAt).getUTCMinutes();
    let auditHealthy = true;
    if (minute % AUDIT_EVERY_MINUTES === 0) {
      const audit = await run("audit", () => runAudit(admin, Date.now()));
      const auditResult = audit.result as { failing?: string[] } | undefined;
      if (!audit.ok || (auditResult?.failing?.length ?? 0) > 0) auditHealthy = false;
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

    const dispatchAllowed = recovery.ok && protectiveExitsHealthy && shouldDispatchWorkerAlerts({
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
        // The earlier market snapshot may be stale after settlement, ingestion, audit,
        // or training. Refresh Kalshi quotes immediately before alert evaluation.
        const marketErrors: string[] = [];
        const freshMarkets = await loadMarkets(Date.now(), marketErrors);
        if (!freshMarkets.views.length || marketErrors.length) {
          throw new Error(marketErrors.join("; ") || "No current Kalshi markets available for alert evaluation");
        }
        await maybeDispatchTelegramAlerts(admin, freshMarkets.views, context.guards, Date.now());
        return { evaluatedMarkets: freshMarkets.views.length, marketErrors };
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
      protectiveExitsSkipped: !protectiveExitsHealthy,
    };
  } finally {
    // The database release RPC compares the per-invocation owner token atomically.
    // An expired invocation can therefore never release a successor's lease.
    const { data: released, error } = await admin.rpc("release_worker_lease", {
      p_name: LEASE_NAME,
      p_owner_token: ownerToken,
    }).abortSignal(AbortSignal.timeout(4000));
    if (error) console.error("Worker lease release failed; lease will expire automatically", error);
    else if (!released) console.warn("Worker lease ownership changed before release; leaving successor lease untouched");
  }
}
