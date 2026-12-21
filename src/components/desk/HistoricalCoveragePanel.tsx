import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getPublicHistoricalCoverage } from "@/lib/desk-data.functions";

const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

export function HistoricalCoveragePanel({ compact = false }: { compact?: boolean }) {
  const query = useQuery({
    queryKey: ["historical-candle-coverage"],
    queryFn: () => getPublicHistoricalCoverage(),
    refetchInterval: 30_000,
    staleTime: 15_000,
    retry: 1,
  });
  const data = query.isError ? undefined : query.data;
  const fresh = data?.assets.filter((row) => row.status === "fresh").length ?? 0;
  const headline = query.isPending
    ? "Checking stored candle history…"
    : !data
      ? "Stored candle history status unavailable"
      : `${fresh} of ${data.assets.length} assets have fresh stored candles`;

  return (
    <section className="desk-card space-y-2 text-sm" aria-label="Stored training candles">
      <h3 className="desk-label">Stored training candles</h3>
      <p role="status" className="font-medium">{headline}</p>
      <p className="text-xs text-muted-foreground">Coinbase history used for training. A running worker or a live quote does not mean this history is current.</p>
      {data && <p className="text-xs text-muted-foreground">Checked <time dateTime={data.checkedAt}>{time.format(new Date(data.checkedAt))}</time> · fresh means a closed 1-minute candle no more than two minutes old.</p>}
      {data && data.assets.some((row) => row.status !== "fresh") && (
        <p role="alert" className="text-xs text-wa">Some assets have stale or missing stored price history. Affected signals and simulated entries stay paused when required evidence is missing.</p>
      )}
      {compact ? (
        <Link className="inline-flex min-h-11 items-center underline" to="/desk/$section" params={{ section: "system-health" }}>See per-asset status</Link>
      ) : data ? (
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {data.assets.map((row) => (
            <div key={row.asset} className="rounded border border-border p-2">
              <dt className="font-medium">{row.asset}</dt>
              <dd className="text-sm capitalize">{row.status}</dd>
              <dd className="text-xs text-muted-foreground">{row.latest ? <time dateTime={row.latest}>{time.format(new Date(row.latest))}</time> : "No verified timestamp"}</dd>
            </div>
          ))}
        </dl>
      ) : query.isError ? (
        <button type="button" className="min-h-11 underline" onClick={() => void query.refetch()}>Retry history status</button>
      ) : null}
    </section>
  );
}
