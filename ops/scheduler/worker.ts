// Standalone Cloudflare scheduler, never imported by the public dashboard.
export const WORKER_URL = "https://verifiable-forecast-horizon.lovable.app/api/worker";
type Env = { LOVABLE_CRON_SECRET?: string };

export async function dispatchScheduledWorker(env: Env, request: typeof fetch = fetch): Promise<void> {
  const secret = env.LOVABLE_CRON_SECRET;
  if (!secret || !/^[^\s,]+$/.test(secret)) throw new Error("Scheduler credential unavailable or invalid");

  // No redirects, automatic retries, query-string credentials or response-body logging.
  let response: Response;
  try {
    response = await request(WORKER_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new Error("Scheduled worker request failed");
  }
  if (response.status !== 200) throw new Error(`Scheduled worker returned HTTP ${response.status}`);

  let status: unknown;
  try {
    const body: unknown = await response.json();
    status = body && typeof body === "object" && "status" in body ? body.status : null;
  } catch {
    throw new Error("Scheduled worker returned invalid JSON");
  }
  if (status === "busy") throw new Error("Scheduled worker skipped: lease busy");
  if (status !== "ok") throw new Error("Scheduled worker did not confirm completion");
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await dispatchScheduledWorker(env);
  },
};
