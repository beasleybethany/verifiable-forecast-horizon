import { MARKS } from "@/lib/desk/forecast";
import { fmtEt, fmtCentralTimestamp } from "@/lib/desk/format";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

export function CheckpointTimeline({ asset, market, now, rows, status }: {
  asset: string; market?: MarketView | undefined; now: number; rows: PublicRecord[]; status: "pending" | "error" | "success";
}) {
  const active = market && market.windowStart <= now && market.windowEnd > now;
  return <section className="desk-card space-y-2" aria-label="Checkpoint progress">
    <h3 className="desk-label">{asset} · checkpoint progress</h3>
    {!active ? <p className="text-sm">No current contract to match. <a className="underline" href="/desk/track-record">See recorded results</a>.</p>
      : <>
        <p className="text-sm break-all">{market.ticker} · closes {fmtEt(market.windowEnd)} Central</p>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MARKS.map(minute => {
            const scheduled = market.windowStart + minute * 60000;
            const row = status === "success" ? rows.filter(item => item.kind === "prediction" &&
              item.asset === market.asset && item.ticker === market.ticker && item.minute === minute &&
              Date.parse(item.window_start) === market.windowStart)
              .reduce<PublicRecord | undefined>((last, item) => !last || Date.parse(item.captured_at) > Date.parse(last.captured_at) ? item : last, undefined) : undefined;
            const time = row ? Date.parse(row.captured_at) : NaN;
            const matchedOutcome = (row?.official_result === "YES" || row?.official_result === "NO") && row.official_direction != null;
            const label = status === "pending" ? "Checking history…" : status === "error" ? "History unavailable"
              : row?.missed ? "Marked missed" : row?.direction ? (matchedOutcome ? "Scored" : "Forecast captured")
              : row ? "Checked; no forecast" : now < scheduled ? "Scheduled" : "No record yet";
            return <li key={minute} className="rounded border p-2 text-sm">
              <strong>{minute} min</strong><p>{label}</p>
              <p className="text-xs text-muted-foreground">{row && !row.missed && Number.isFinite(time) ? fmtCentralTimestamp(time) : `${fmtEt(scheduled)} Central`}</p>
            </li>;
          })}
        </ol>
      </>}
    <p className="text-xs text-muted-foreground">Each marker shows what’s recorded for this contract. A missing record isn’t proof of a missed run. These checks are separate from simulated trades.</p>
  </section>;
}
