import type { StreamStatus } from "@/hooks/useBackendStream";

export function backendSnapshotLabel(status: StreamStatus, hasSnapshot: boolean, issueCount: number) {
  if (status==="paused") return "Live checks paused on this page";
  if (status==="connecting") return "Connecting to the dashboard data…";
  if (status==="stale") return hasSnapshot ? "Dashboard snapshot is stale" : "Dashboard snapshot unavailable";
  if (!hasSnapshot) return "Dashboard snapshot unavailable";
  return issueCount>0 ? "Dashboard connected; some inputs are unavailable" : "Dashboard connected";
}
