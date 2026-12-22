import { SITE_COPY } from "@/lib/desk/site-copy";
import { useQuery } from "@tanstack/react-query";
import { type PaperHealthFailure } from "@/lib/desk/paper-health";
import { getPaperHealth } from "@/lib/paper-health.functions";

const labels=SITE_COPY.health.labels;
const failures: Record<PaperHealthFailure["code"],string> = SITE_COPY.health.failures;
const central = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
});

const shortStage=SITE_COPY.health.stages;
const shortStatus: Record<keyof typeof labels, string> = {
  "never-recorded": "No record", running: "Running", healthy: "Completed",
  failed: "Failed", stale: "No recent run", unavailable: "Unavailable",
};

export function PaperHealth({ compact = false }: { compact?: boolean } = {}) {
  const query = useQuery({
    queryKey: ["scheduled-paper-health"], queryFn: () => getPaperHealth(), refetchInterval: 60_000, staleTime: 30_000, retry: 1,
  });
  if (compact && query.isSuccess) return <details className="desk-card instrument-worker">
    <summary aria-label="Worker status and last-run details">
      <span className="desk-label">{SITE_COPY.minute.background}</span>
      <span className="instrument-worker-strip">
        {query.data.map(row => <span key={row.stage} className="instrument-job" data-job={row.status}>
          {shortStage[row.stage]} <strong>{shortStatus[row.status]}</strong>
          {row.recentFailure && <span className="instrument-job-incidence">Recent failure</span>}
        </span>)}
      </span>
    </summary>
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      {query.data.map(row => <div key={row.stage} className="rounded-lg border p-3 text-xs">
        <h4 className="font-semibold">{shortStage[row.stage]}</h4>
        <p>{labels[row.status]}{row.startedAt && <> · <time dateTime={row.startedAt}>{central.format(new Date(row.startedAt))}</time></>}</p>
        {row.recentFailure && <p>{failures[row.recentFailure.code]} <time dateTime={row.recentFailure.finishedAt}>{central.format(new Date(row.recentFailure.finishedAt))}</time></p>}
      </div>)}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">A finished candle collection run does not verify live exchange trades. A completed check may still produce no forecast.</p>
  </details>;
  return <section className="desk-card text-sm" aria-label={SITE_COPY.minute.background}>
    <h3 className="desk-label">{SITE_COPY.minute.background}</h3>
    <p className="mt-2 text-muted-foreground">These cards show each background job and its last recorded failure. The price collector saves closed candles; the live trade feed is a separate check. A completed job may still record no forecast or skip a simulation.</p>
    {query.isPending ? <p role="status" className="mt-2">Checking worker status…</p> : query.isError ? <>
      <p role="alert" className="mt-2">Worker status unavailable.</p>
      <button type="button" className="min-h-11 underline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry worker status</button>
    </> : <dl className="mt-3 grid gap-2 sm:grid-cols-3">
      {query.data.map(row => <div key={row.stage} className="rounded-md border border-border p-2.5">
        <dt className="font-medium">{shortStage[row.stage]}</dt>
        <dd className={"mt-1 inline-flex rounded-md border px-2 py-0.5 text-xs font-medium " + (row.status==="healthy"?"border-up/40 bg-up/10 text-up":row.status==="failed"||row.status==="stale"?"border-dn/40 bg-dn/10 text-dn":row.status==="running"?"border-wa/40 bg-wa/10 text-wa":"border-border bg-secondary text-muted-foreground")} role="status">{labels[row.status]}</dd>
        <dd className="mt-1 text-xs text-muted-foreground">{row.startedAt ? <>Last start: <time dateTime={row.startedAt}>{central.format(new Date(row.startedAt))}</time></> : "No time to show"}</dd>
        {row.recentFailure && <dd className="mt-2 border-t pt-2 text-xs">
          <p className="text-muted-foreground">Recent failure: <time dateTime={row.recentFailure.finishedAt}>{central.format(new Date(row.recentFailure.finishedAt))}</time></p>
          <p>{failures[row.recentFailure.code]}</p>
        </dd>}
      </div>)}
    </dl>}
  </section>;
}
