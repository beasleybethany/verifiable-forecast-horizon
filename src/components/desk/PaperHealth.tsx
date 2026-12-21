import { useQuery } from "@tanstack/react-query";
import { PAPER_HEALTH_STAGES } from "@/lib/desk/paper-health";
import { getPaperHealth } from "@/lib/paper-health.functions";

const labels = {
  "never-recorded": "No run recorded",
  running: "Running",
  healthy: "Recent run completed",
  failed: "Last run failed",
  stale: "No recent run",
  unavailable: "Status unavailable",
} as const;
const central = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
});

export function PaperHealth() {
  const query = useQuery({
    queryKey: ["scheduled-paper-health"], queryFn: () => getPaperHealth(), refetchInterval: 60_000, staleTime: 30_000, retry: 1,
  });
  return <section className="desk-card text-sm" aria-label="Automatic paper worker">
    <h3 className="desk-label">Automatic paper worker</h3>
    <p className="mt-2 text-muted-foreground">These cards show the last run for each job. A completed job may still record no forecast or skip a simulation.</p>
    {query.isPending ? <p role="status" className="mt-2">Checking worker status…</p> : query.isError ? <>
      <p role="alert" className="mt-2">Worker status unavailable.</p>
      <button type="button" className="min-h-11 underline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry worker status</button>
    </> : <dl className="mt-3 grid gap-2 sm:grid-cols-3">
      {query.data.map(row => <div key={row.stage} className="rounded-md border border-border p-3">
        <dt className="font-medium">{PAPER_HEALTH_STAGES[row.stage].label}</dt>
        <dd className="mt-1" role="status">{labels[row.status]}</dd>
        <dd className="mt-1 text-xs text-muted-foreground">{row.startedAt ? <>Last start: <time dateTime={row.startedAt}>{central.format(new Date(row.startedAt))}</time></> : "No time to show"}</dd>
      </div>)}
    </dl>}
  </section>;
}
