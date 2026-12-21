// Standalone Cloudflare scheduler; never imported by the public dashboard.
export const WORKER_PATH = "/api/worker";

type D1Statement = {
  bind(...values: Array<string | number | null>): { run(): Promise<unknown> };
  all(): Promise<{ results?: Array<Record<string, unknown>> }>;
};
type D1RunDatabase = { prepare(sql: string): D1Statement };
export type Env = {
  APP_ORIGIN?: string;
  COLLECTOR_MODE?: string;
  PAPER_PRECISE_CAPTURE?: string;
  FORECAST_CRON_SECRET?: string;
  RUNS?: D1RunDatabase;
};

export function resolveWorkerUrl(env: Env): string {
  const origin = env.APP_ORIGIN?.trim();
  if (!origin) throw new Error("Scheduler app origin unavailable");

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("Scheduler app origin invalid");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password
    || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("Scheduler app origin invalid");
  }
  const mode = env.COLLECTOR_MODE?.trim() || "full";
  if (mode !== "full" && mode !== "spot" && mode !== "paper") throw new Error("Scheduler collector mode invalid");
  const worker = new URL(WORKER_PATH, parsed);
  if (mode !== "full") worker.searchParams.set("mode", mode);
  return worker.toString();
}

function requiredSecret(env: Env): string {
  const secret = env.FORECAST_CRON_SECRET?.trim();
  if (!secret || !/^[^\s,]+$/.test(secret)) {
    throw new Error("Scheduler credential unavailable or invalid");
  }
  return secret;
}

export function nextPreciseTarget(now: number): number | null {
  const next = (Math.floor(now / 60_000) + 1) * 60_000;
  return [3, 6, 9, 12].includes(new Date(next).getUTCMinutes() % 15) ? next : null;
}

export async function dispatchScheduledWorker(env: Env, request: typeof fetch = globalThis.fetch.bind(globalThis), target?: number): Promise<void> {
  const base = resolveWorkerUrl(env);
  let url = base;
  if (target !== undefined) {
    if (env.COLLECTOR_MODE?.trim() !== "paper" || env.PAPER_PRECISE_CAPTURE !== "on") throw new Error("Precise paper mode is off");
    const precise = new URL(base);
    precise.searchParams.set("mode", "precise");
    precise.searchParams.set("target", String(target));
    url = precise.toString();
  }
  const secret = requiredSecret(env);

  // No redirects, automatic retries, query-string credentials or response-body logging.
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    response = await request(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      // Inspect a redirect without ever following it or exposing its target.
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? error.name : "";
    if (controller.signal.aborted || name === "AbortError" || name === "TimeoutError") {
      throw new Error("Scheduled worker timed out");
    }
    throw new Error("Scheduled worker transport failed");
  } finally {
    clearTimeout(timer);
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Scheduled worker redirect refused");
  }
  if (response.status !== 200) throw new Error(`Scheduled worker returned HTTP ${response.status}`);

  let status: unknown;
  try {
    const body: unknown = await response.json();
    status = body && typeof body === "object" && "status" in body ? body.status : null;
    const mode = target !== undefined ? "precise" : env.COLLECTOR_MODE?.trim();
    if ((mode === "spot" || mode === "paper" || mode === "precise") &&
        (!body || typeof body !== "object" || !("scope" in body) || body.scope !== mode)) {
      status = null;
    }
  } catch {
    throw new Error("Scheduled worker returned invalid JSON");
  }
  if (status === "busy") throw new Error("Scheduled worker skipped: lease busy");
  if (status !== "ok") throw new Error("Scheduled worker did not confirm completion");
}

function failureDetails(error: unknown): { httpStatus: number | null; code: string } {
  const message = error instanceof Error ? error.message : "";
  const http = /returned HTTP (\d{3})$/.exec(message);
  if (http) return { httpStatus: Number(http[1]), code: `http_${http[1]}` };
  if (message.includes("origin") || message.includes("collector mode")) return { httpStatus: null, code: "configuration" };
  if (message.includes("credential")) return { httpStatus: null, code: "configuration" };
  if (message.includes("lease busy")) return { httpStatus: null, code: "lease_busy" };
  if (message.includes("invalid JSON")) return { httpStatus: null, code: "invalid_response" };
  if (message.includes("timed out")) return { httpStatus: null, code: "timeout" };
  if (message.includes("redirect refused")) return { httpStatus: null, code: "redirect_refused" };
  if (message.includes("transport failed")) return { httpStatus: null, code: "network" };
  return { httpStatus: null, code: "worker_not_confirmed" };
}

async function recordRun(
  env: Env,
  startedAt: number,
  outcome: "ok" | "error",
  httpStatus: number | null,
  failureCode: string | null,
): Promise<void> {
  if (!env.RUNS) {
    console.error("Scheduler D1 binding unavailable");
    return;
  }
  const finishedAt = Date.now();
  try {
    await env.RUNS.prepare(
      "INSERT INTO worker_runs (started_at, finished_at, outcome, http_status, elapsed_ms, failure_code) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(
      new Date(startedAt).toISOString(),
      new Date(finishedAt).toISOString(),
      outcome,
      httpStatus,
      finishedAt - startedAt,
      failureCode,
    ).run();
  } catch {
    // Keep response bodies, URLs and credentials out of Cloudflare logs.
    console.error("Scheduler run audit write failed");
  }
}

async function healthResponse(env: Env): Promise<Response> {
  if (!env.RUNS) return Response.json({ status: "unavailable" }, { status: 503 });
  try {
    const result = await env.RUNS.prepare(
      "SELECT finished_at, outcome, http_status, elapsed_ms, failure_code FROM worker_runs ORDER BY id DESC LIMIT 1",
    ).all();
    return Response.json(
      { service: "horizon-observatory-scheduler", mode: env.COLLECTOR_MODE?.trim() || "full", lastRun: result.results?.[0] ?? null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/healthz") return healthResponse(env);
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  },
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const startedAt = Date.now();
    const target = env.COLLECTOR_MODE?.trim() === "paper" && env.PAPER_PRECISE_CAPTURE === "on"
      ? nextPreciseTarget(startedAt) : null;
    if (target !== null) {
      // Cloudflare waits outside Vercel. Never wait or request again on a missed target.
      const dispatchAt = async () => {
        await new Promise(resolve => setTimeout(resolve, Math.max(0, target - Date.now())));
        if (Date.now() > target + 5000) return;
        await dispatchScheduledWorker(env, undefined, target);
      };
      // Keep ordinary spot/settlement telemetry independent of precision transport.
      const normal = runScheduled(env, startedAt);
      const [ordinary, exact] = await Promise.allSettled([normal, dispatchAt()]);
      if (exact.status === "rejected") console.warn("Precise paper request did not complete; scheduled capture will account for missed marks");
      if (ordinary.status === "rejected") throw ordinary.reason;
      return;
    }
    await runScheduled(env, startedAt);
  },
};

async function runScheduled(env: Env, startedAt: number): Promise<void> {
    try {
      await dispatchScheduledWorker(env);
      await recordRun(env, startedAt, "ok", 200, null);
    } catch (error) {
      const details = failureDetails(error);
      await recordRun(env, startedAt, "error", details.httpStatus, details.code);
      throw error;
    }
}
