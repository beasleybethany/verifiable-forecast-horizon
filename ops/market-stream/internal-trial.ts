// Private one-shot test harness for a stage with no public routes.
import { ASSETS } from "../../src/lib/desk/assets";
import { PILOT_MS } from "../../src/lib/desk/market-stream-pilot";
type Stub = { fetch(request: Request): Promise<Response> };
type Env = {
  STREAM: { idFromName(name: string): unknown; get(id: unknown): Stub };
  MARKET_STREAM_PILOT_ENABLED?: string;
  MARKET_STREAM_PILOT_SECRET?: string;
  MARKET_STREAM_PILOT_RUN_AT?: string;
};
const SERIES = ASSETS.filter((a) => a.kind === "crypto").map((a) => a.series);

// This is only the staging admission window, not the production checkpoint grace.
const ADMISSION_MS = 60_000;
// The scheduled controller officially supplies milliseconds. The provider's
// event record also represents timestamps in integer epoch seconds. Accept
// either representation only when it resolves to the exact pinned UTC minute.
function normalizedScheduledMs(scheduledAt: number) {
  return Number.isSafeInteger(scheduledAt) && scheduledAt > 0 && scheduledAt < 100_000_000_000
    ? scheduledAt * 1000
    : scheduledAt;
}
function trialRejection(env: Env, scheduledAt: number, now: number) {
  const target = Number(env.MARKET_STREAM_PILOT_RUN_AT);
  if (env.MARKET_STREAM_PILOT_ENABLED !== "on") return "disabled";
  if (!env.MARKET_STREAM_PILOT_SECRET || env.MARKET_STREAM_PILOT_SECRET.length < 32)
    return "secret_unavailable";
  if (!Number.isSafeInteger(target) || target <= 0 || target % ADMISSION_MS !== 0)
    return "invalid_target";
  // Cloudflare may dispatch the intended occurrence several seconds late.
  // Require both event and wall clock to remain inside the same pinned UTC
  // minute. A retained yearly cron, early event or later minute still fails.
  const eventMs = normalizedScheduledMs(scheduledAt);
  if (!Number.isSafeInteger(eventMs) || eventMs < target || eventMs >= target + ADMISSION_MS)
    return "wrong_occurrence";
  if (!Number.isSafeInteger(now) || now < eventMs || now >= target + ADMISSION_MS)
    return "outside_admission_window";
  return null;
}
export function scheduledTrialAllowed(env: Env, scheduledAt: number, now: number) {
  return trialRejection(env, scheduledAt, now) === null;
}
type Row = {
  asset: string;
  requiredFeedsHealthy: boolean;
  liveVenueCount: number;
  sources?: { source: string; live: boolean; ageMs?: number | null }[];
};
type Snapshot = {
  active: boolean;
  observedAt: number;
  acceptedEvents: number;
  rejectedEvents: number;
  venues: { source: string; connected: boolean; reconnects: number }[];
  assets: Row[];
  quotes?: { upstreamRequests: number; cooldownMs: number };
};
type Quote = { status: number; receivedAt: number | null; retryAfterMs: number };
export async function runInternalTrial(
  env: Env,
  scheduledAt: number,
  options: {
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    report?: (value: Record<string, unknown>) => void;
  } = {},
) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const report = options.report ?? ((value) => console.log(JSON.stringify(value)));
  const checkedAt = now();
  const reason = trialRejection(env, scheduledAt, checkedAt);
  if (reason) {
    report({
      kind: "market_stream_pilot",
      stage: "admission_rejected",
      reason,
      scheduledAt,
      checkedAt,
    });
    return;
  }
  report({
    kind: "market_stream_pilot",
    stage: "admitted",
    scheduledAt,
    normalizedScheduledAt: normalizedScheduledMs(scheduledAt),
    checkedAt,
  });
  const stub = env.STREAM.get(env.STREAM.idFromName("bounded-public-market-pilot-v1"));
  const call = (path: string, method = "GET") =>
    stub.fetch(
      new Request("https://pilot.internal" + path, {
        method,
        headers: { Authorization: "Bearer " + env.MARKET_STREAM_PILOT_SECRET },
      }),
    );
  let started = false;
  try {
    const start = await call("/pilot/start", "POST");
    if (!start.ok) {
      report({
        kind: "market_stream_pilot",
        stage: "not_started",
        status: start.status,
        scheduledAt,
      });
      return;
    }
    started = true;
    const result = (await start.json()) as { expiresAt: number };
    report({
      kind: "market_stream_pilot",
      stage: "started",
      scheduledAt,
      startedAt: now(),
      expiresAt: result.expiresAt,
    });
    const deadline = Math.min(result.expiresAt, now() + PILOT_MS);
    for (let i = 0; i < 10; i++) {
      const remaining = deadline - now();
      if (remaining < 2_000) break;
      const sample = await call("/pilot/snapshot");
      if (!sample.ok) {
        report({
          kind: "market_stream_pilot",
          stage: "snapshot_unavailable",
          status: sample.status,
        });
        break;
      }
      const data = (await sample.json()) as Snapshot;
      if (!data.active) {
        report({
          kind: "market_stream_pilot",
          stage: "expired_early",
          observedAt: data.observedAt,
        });
        break;
      }
      // Only expose bounded non-sensitive observational diagnostics, not prices
      // or raw provider bodies. One series at a time, identical concurrent
      // requests demonstrate coalescing without adding cross-series load.
      const series = SERIES[i % SERIES.length]!;
      const quotes = await Promise.all([
        call("/pilot/quote?series=" + series),
        call("/pilot/quote?series=" + series),
      ]);
      const results = await Promise.all(
        quotes.map(async (r) => ({
          status: r.status,
          value: (await r.json().catch(() => null)) as Quote | null,
        })),
      );
      const a = results[0]!,
        b = results[1]!;
      report({
        kind: "market_stream_pilot",
        stage: "sample",
        sample: i + 1,
        at: data.observedAt,
        acceptedEvents: data.acceptedEvents,
        rejectedEvents: data.rejectedEvents,
        venues: data.venues,
        assets: data.assets.map((v) => ({
          asset: v.asset,
          requiredFeedsHealthy: v.requiredFeedsHealthy,
          liveVenueCount: v.liveVenueCount,
          sourceAges: v.sources?.map((s) => ({ source: s.source, live: s.live, ageMs: s.ageMs })),
        })),
        upstreamRequests: data.quotes?.upstreamRequests,
        series,
        quoteStatuses: [a.status, b.status],
        quoteReceiptMatched:
          a.status === 200 &&
          b.status === 200 &&
          a.value?.receivedAt !== null &&
          a.value?.receivedAt === b.value?.receivedAt,
        cooldownMs: a.value?.retryAfterMs ?? null,
      });
      const wait = Math.min(30_000, deadline - now());
      if (wait <= 0) break;
      await sleep(wait);
    }
  } catch {
    report({ kind: "market_stream_pilot", stage: "internal_error", at: now() });
  } finally {
    if (started) {
      try {
        const stopped = await call("/pilot/stop", "POST");
        const final = (await (await call("/pilot/snapshot")).json()) as Snapshot;
        report({
          kind: "market_stream_pilot",
          stage: "stopped",
          at: now(),
          stopStatus: stopped.status,
          active: final.active,
          acceptedEvents: final.acceptedEvents,
          rejectedEvents: final.rejectedEvents,
          venues: final.venues,
          upstreamRequests: final.quotes?.upstreamRequests,
          liveAssets: final.assets.filter((a) => a.requiredFeedsHealthy).length,
        });
      } catch {
        report({ kind: "market_stream_pilot", stage: "stop_not_confirmed", at: now() });
      }
    }
  }
}
