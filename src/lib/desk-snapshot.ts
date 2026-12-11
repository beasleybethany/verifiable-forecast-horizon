import type { DeskState } from "./desk/types";

/** Same-origin, read-only transport; do not treat an HTML error page as a market snapshot. */
export async function fetchDeskSnapshot(): Promise<DeskState> {
  const response = await fetch("/api/public/desk-state", { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Market snapshot unavailable");
  }
  const state = await response.json() as DeskState;
  if (state.type !== "state" || !Number.isFinite(state.serverNow) || !Array.isArray(state.markets) || !state.guards) {
    throw new Error("Invalid market snapshot");
  }
  return state;
}
