// A bounded, read-only database readiness probe. Do not add upstream market,
// exchange, scheduler or forecasting calls: those have separate health signals.
import { getAdmin } from "./admin";

export const DATABASE_HEALTH_TIMEOUT_MS = 350;

async function probeDatabase(signal: AbortSignal): Promise<boolean> {
  const admin = await getAdmin();
  // This existing singleton table is indexed by id. HEAD returns no row
  // contents and does not request a count, scan history or alter any data.
  const { error } = await admin.from("public_worker_snapshot")
    .select("id", { head: true }).eq("id", true).limit(1).abortSignal(signal);
  return error === null;
}

let inFlight: Promise<boolean> | undefined;

function checkDatabase(): Promise<boolean> {
  // Concurrent readiness requests share only the in-progress probe. Do not
  // cache a completed success: each new check must observe the dependency.
  if (inFlight) return inFlight;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      // Settle the deadline even if a transport ignores the abort request.
      resolve(false);
      controller.abort();
    }, DATABASE_HEALTH_TIMEOUT_MS);
  });
  const observation = Promise.resolve().then(() => probeDatabase(controller.signal)).catch(() => false);
  inFlight = Promise.race([observation, timeout]).finally(() => {
    clearTimeout(timer);
    inFlight = undefined;
  });
  return inFlight;
}

export async function databaseHealthResponse(): Promise<Response> {
  const healthy = await checkDatabase();
  // Public health is intentionally minimal: no connection strings, keys,
  // server exceptions, raw database details, tables or market state.
  return Response.json({ status: healthy ? "ok" : "unavailable" }, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
