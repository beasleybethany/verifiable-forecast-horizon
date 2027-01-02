import { useQuery } from "@tanstack/react-query";
import type { AssetId } from "@/lib/desk/assets";
import { getPublicHistoricalCoverage } from "@/lib/desk-data.functions";
import type { SpotView } from "@/hooks/useSpotFeeds";
import { liveFeedSummary } from "@/lib/desk/live-display-diagnostics";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { hasFreshClosedCandle } from "@/lib/desk/history-recovery";

export type QuoteStatus = "Connecting" | "Unavailable" | "Cooling down" | "Stale" | "Rules unverified" | "Fresh" | "Contract closed";
export function quoteLabel(status: QuoteStatus, hasPrice: boolean) {
  return status === "Fresh" && !hasPrice ? "No price offered" : status;
}
export function DataTimes({ asset, now, quote, quoteAt, spot, spotAt, marketOnly = false }: {
  asset: AssetId; now: number; quote: string; quoteAt?: number | null | undefined;
  spot?: SpotView | undefined; spotAt?: number | null | undefined; marketOnly?: boolean;
}) {
  const query = useQuery({
    enabled: !marketOnly, queryKey: ["historical-candle-coverage"], queryFn: () => getPublicHistoricalCoverage(),
    refetchInterval: 30_000, staleTime: 15_000, retry: 1,
  });
  const history = query.isSuccess ? query.data?.assets.find(row => row.asset === asset) : undefined;
  const latest = history?.latest ? Date.parse(history.latest) : NaN;
  const historyStatus = marketOnly ? "Not supported" : query.isPending ? "Checking…"
    : history?.status === "missing" ? "No stored candle"
    : Number.isFinite(latest) ? (hasFreshClosedCandle(latest, now) ? "Fresh" : "Stale") : "Unavailable";
  const clock = new Intl.DateTimeFormat("en-US", { timeZone:"America/Chicago", hour:"numeric", minute:"2-digit", second:"2-digit", timeZoneName:"short" });
  const centralDay = new Intl.DateTimeFormat("en-US", { timeZone:"America/Chicago", year:"numeric", month:"numeric", day:"numeric" });
  const seen = (ms?: number | null) => {
    if (ms == null || ms <= 0 || !Number.isFinite(new Date(ms).getTime())) return "No verified timestamp";
    const exact = fmtCentralTimestamp(ms);
    // Compact same-day timestamps; never hide the date on days-old evidence.
    const sameDay = Number.isFinite(new Date(now).getTime()) && centralDay.format(ms) === centralDay.format(now);
    return <time className={sameDay ? "whitespace-nowrap" : ""} dateTime={new Date(ms).toISOString()} title={exact}>{sameDay ? <><span aria-hidden="true">{clock.format(ms)}</span><span className="sr-only">{exact}</span></> : exact}</time>;
  };
  return <dl className="forecast-summary-health" aria-label={`${asset} data sources`}>
    <div><dt>Kalshi contract quote</dt><dd>{quote}<br/><span className="text-xs text-muted-foreground">Last snapshot: {seen(quoteAt)}</span></dd></div>
    <div><dt>Live exchange prices</dt><dd>{marketOnly ? "Not supported" : liveFeedSummary(spot)}<br/><span className="text-xs text-muted-foreground">Last received: {seen(spotAt)}</span></dd></div>
    <div><dt>Stored training prices</dt><dd>{historyStatus}<br/><span className="text-xs text-muted-foreground">Latest 1-minute candle: {seen(latest)}</span></dd></div>
  </dl>;
}
