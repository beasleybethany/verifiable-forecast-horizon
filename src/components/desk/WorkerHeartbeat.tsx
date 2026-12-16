import { useQuery } from "@tanstack/react-query";
import { getWorkerHeartbeat } from "@/lib/worker-heartbeat.functions";
import type { HeartbeatStatus } from "@/lib/desk/worker-heartbeat";

const labels: Record<HeartbeatStatus, string> = {
  "never-recorded": "No scheduled run recorded",
  running: "Checkpoint running",
  healthy: "Recent checkpoint completed",
  failed: "Last checkpoint failed",
  stale: "Scheduled checkpoint stale",
  unavailable: "Heartbeat unavailable",
};

export function WorkerHeartbeat() {
  const query = useQuery({
    queryKey: ["scheduled-checkpoint-heartbeat"],
    queryFn: () => getWorkerHeartbeat(),
    refetchInterval: 30_000,
    staleTime: 15_000,
    retry: 1,
  });
  const data = query.isError ? undefined : query.data;
  const status = data?.status ?? "unavailable";
  const label = query.isPending ? "Checking heartbeat…" : labels[status];
  return (
    <section className="desk-card flex flex-wrap items-center justify-between gap-2 text-xs" aria-label="Scheduled checkpoint heartbeat">
      <div>
        <div className="desk-label">Scheduled checkpoint worker</div>
        <p role="status" className="mt-1 font-medium text-foreground">{label}</p>
        {(status === "stale" || status === "failed" || status === "unavailable" || status === "never-recorded") && (
          <p role="alert" className="mt-1 text-wa">Worker protection gate is not healthy; signal dispatch and order entry stay blocked.</p>
        )}
        <p className="mt-1 text-muted-foreground">Scheduled checkpoint stage only. Not proof of fresh prices, successful captures or a healthy full pipeline.</p>
      </div>
      <div className="text-muted-foreground sm:text-right">
        {data?.startedAt && <p>Last start (UTC): <time dateTime={data.startedAt}>{new Date(data.startedAt).toISOString()}</time></p>}
        {data?.finishedAt && <p>Last finish (UTC): <time dateTime={data.finishedAt}>{new Date(data.finishedAt).toISOString()}</time></p>}
        <p>Stale after 3 minutes · refreshes every 30 seconds</p>
        {query.isError && <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="mt-2 min-h-11 rounded-md border border-border px-3 hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry heartbeat"}</button>}
      </div>
    </section>
  );
}
