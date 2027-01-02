import { useState } from "react";
import { PairedCheckpointChart } from "./PairedCheckpointChart";
import { useQuery } from "@tanstack/react-query";
import { getPublicAssetCheckpoints } from "@/lib/desk-data.functions";
import { MARKS } from "@/lib/desk/forecast";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { captureGraceMs } from "@/lib/desk/paper-schedule";
import { captureDelayMs, publicPaperSkipLabel, type PublicRecord } from "@/lib/desk/public-research";
import { recordedFeedFaultLabel } from "@/lib/desk/feed-health";
import { checkpointForecast, checkpointScorecard } from "@/lib/desk/checkpoint-scorecard";
import type { AssetId } from "@/lib/desk/assets";
import type { MarketView } from "@/lib/desk/types";

type Window = { ticker: string; start: number; end: number };
const minutes: readonly number[] = MARKS;
const MS = 60_000;
const GRACE = captureGraceMs(false);

function validWindow(w: Window, now: number) {
  return !!w.ticker.trim() && Number.isSafeInteger(w.start) && Number.isSafeInteger(w.end) &&
    w.start > 0 && w.end - w.start === 15 * MS && w.start <= now;
}

function windowKey(w: Window) {
  return JSON.stringify([w.ticker, w.start, w.end]);
}

function selectCheckpointWindows(asset: AssetId, market: MarketView | undefined, now: number, rows: PublicRecord[]) {
  const relevant = rows.filter(r => r.asset === asset && r.kind === "prediction" && minutes.includes(r.minute));
  const active = new Map<string, Window>();
  const closed = new Map<string, Window>();
  for (const r of relevant) {
    const w = { ticker: r.ticker, start: Date.parse(r.window_start), end: Date.parse(r.window_end) };
    if (validWindow(w, now)) (w.end <= now ? closed : active).set(windowKey(w), w);
  }
  const live = market?.asset === asset && market.mappingVerified && ["active","open"].includes(market.status)
    ? { ticker: market.ticker, start: market.windowStart, end: market.windowEnd } : undefined;
  const reportedLive = live && validWindow(live, now) && live.end > now ? live : undefined;
  const recordedLive = active.size === 1 ? [...active.values()][0] : undefined;
  return {
    current: reportedLive ?? recordedLive,
    source: reportedLive ? "Verified Kalshi contract metadata" : recordedLive ? "Stored checkpoint history" : null,
    ambiguous: !reportedLive && active.size > 1,
    closed: [...closed.values()].sort((a,b) => b.end-a.end || a.ticker.localeCompare(b.ticker)),
    relevant,
  };
}

function DeskTime({ms}:{ms:number}) {
  return <time dateTime={new Date(ms).toISOString()}>{fmtCentralTimestamp(ms)}</time>;
}

function WindowMarks({asset,window,rows,now,closed,source,historical=false}:{asset:AssetId;window:Window;rows:PublicRecord[];now:number;closed:boolean;source?:string|null;historical?:boolean}) {
  const marks = MARKS.map(minute => {
    const scheduled = window.start + minute * MS;
    const row = rows.filter(item => item.ticker === window.ticker && item.minute === minute &&
      Date.parse(item.window_start) === window.start && Date.parse(item.window_end) === window.end &&
      Date.parse(item.scheduled_at) === scheduled &&
      Number.isFinite(Date.parse(item.captured_at)) && Date.parse(item.captured_at) >= scheduled && Date.parse(item.captured_at) <= now)
      .reduce<PublicRecord|undefined>((last,item) => !last || Date.parse(item.captured_at) > Date.parse(last.captured_at) ? item : last,undefined);
    return {minute,scheduled,row};
  });
  const heading = closed ? historical ? "Earlier recorded closed window" : "Latest recorded closed window" : "Current window";
  return <section className="space-y-2" aria-label={closed ? heading : "Current window checkpoints"}>
    <h4 className="font-medium">{heading}</h4>
    <p className="text-xs break-all">{window.ticker} · {closed ? "Closed" : "Closes"} <DeskTime ms={window.end}/></p>
    {source && <p className="text-xs text-muted-foreground">Window source: {source}. This does not establish a fresh quote.</p>}
    <p className="text-xs text-muted-foreground">{marks.filter(mark => mark.row).length} of {MARKS.length} checkpoints have a record for this window.</p>
    <div className="instrument-timeline" aria-hidden="true">
      <span>0m</span>
      {marks.map(({ minute, row }) => {
        const offset = row ? captureDelayMs(row) : null;
        return <div key={minute} data-mark={row?.missed ? "miss" : row ? "recorded" : "empty"}>
          <b>{minute}m</b><span>{row?.missed ? "Miss" : offset !== null ? `+${(offset / 1000).toFixed(2)}s` : row ? "Logged" : "—"}</span>
        </div>;
      })}
      <span>15m</span>
    </div>
    {!closed && <div className="grid gap-2 rounded-lg border border-border p-2" role="region" aria-label="Saved forecasts for the current window">
      <div><h5 className="font-semibold">Checkpoint forecasts</h5>
        <p className="text-xs text-muted-foreground">Saved research estimates, refreshed about every 30 seconds.</p></div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {marks.map(({minute, scheduled, row}) => {
          const delay = row ? captureDelayMs(row) : null;
          const t = row ? Date.parse(row.captured_at) : NaN;
          const forecast = row ? checkpointForecast(row) : null;
          const call = delay !== null && delay <= GRACE && t < window.end && forecast?.yes != null
            ? forecast?.direction : null;
          const late = delay !== null && (delay > GRACE || t >= window.end);
          const status = call === "UP" ? "Forecast: Up" : call === "DOWN" ? "Forecast: Down"
            : now < scheduled ? "Upcoming" : row?.missed ? "Checkpoint missed"
            : late ? "Late capture" : row ? "No forecast"
            : now - scheduled <= GRACE ? "Waiting for capture" : "No saved check";
          const blockReason = row ? publicPaperSkipLabel(row.skip_reason) : null;
          return <li key={minute} className="min-w-0 rounded border border-border bg-secondary/30 p-2">
            <p className="desk-num text-xs">{minute} min</p>
            <p className="text-sm font-semibold">{status}</p>
            <p className="text-xs text-muted-foreground">{call && forecast?.yes != null
              ? `Model YES ${(forecast.yes * 100).toFixed(1)}%`
              : row && !row.missed ? (late ? "Too late to use for this checkpoint." : blockReason === "No specific reason recorded." ? "Reason unavailable" : blockReason)
              : <DeskTime ms={scheduled} />}</p>
          </li>;
        })}
      </ol>
      <div className="border-t border-border pt-2 text-xs">
        <p><strong>Paper trading is checked separately.</strong> A forecast here does not mean a simulated trade qualified.</p>
        <a className="inline-flex min-h-11 items-center underline" href={`/desk/track-record?asset=${encodeURIComponent(asset)}`}>See paper trade results</a>
      </div>
    </div>}
    <ol className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-4">
      {marks.map(({minute,scheduled,row}) => {
        const loggedAt = row ? Date.parse(row.captured_at) : NaN;
        const result = row ? checkpointForecast(row) : null;
        const direction = result?.direction ?? null;
        const correct = result?.correct ?? null;
        const delay = row ? captureDelayMs(row) : null;
        const settlement = !direction || row?.missed ? null : correct !== null
          ? (correct ? "Correct direction" : "Incorrect direction")
          : row?.official_result === "PENDING" ? "Outcome not recorded; result may be awaiting verification or grading withheld"
          : row?.official_result === "YES" || row?.official_result === "NO" ? "Official result recorded; direction not scorable"
          : "No scorable official result";
        const label = row?.missed ? "Missed: outside 5s grace" : direction ? (correct !== null ? "Scored" : "Forecast recorded")
          : row ? "Checked; no forecast" : now < scheduled ? "Scheduled" : closed ? "Not recorded" : "No record yet";
        return <li key={minute} className="min-w-0 rounded border p-2 text-sm">
          <strong>{minute} min</strong><p>{label}</p>
          <p className="text-xs text-muted-foreground">Due <DeskTime ms={scheduled}/></p>
          {row && <p className="text-xs text-muted-foreground">
            {delay === null ? "Logged" : "Spot captured"} <DeskTime ms={loggedAt}/>
            {row.missed && loggedAt-scheduled>GRACE ? ` (+${((loggedAt-scheduled)/1000).toFixed(1)}s to log the miss)` : ""}
          </p>}
          {delay !== null && <p className="text-xs">Capture delay: {(delay/1000).toFixed(3)}s · {delay <= GRACE && loggedAt < window.end ? "Within timing window" : "Outside timing window"}</p>}
          {!row?.missed && direction && <p>Call: {direction}{correct !== null ? ` · Official: ${row!.official_direction}` : ""}</p>}
          {result?.yes != null && result.midpoint != null && <div className="instrument-pair" aria-hidden="true">
            <i style={{ width: `${result.yes * 100}%` }} />
            <i style={{ width: `${result.midpoint * 100}%` }} />
          </div>}
          {result?.yes != null && <p className="text-xs">Horizon estimate: YES {(result.yes*100).toFixed(1)}%</p>}
          {result?.midpoint != null && <p className="text-xs">Recorded Kalshi midpoint: YES {(result.midpoint*100).toFixed(1)}% · {result.favorite ? `favored ${result.favorite}` : "no favorite"}</p>}
          {settlement && <p className="text-xs">{settlement}{correct !== null ? ` · Kalshi settled ${row!.official_result}` : ""}</p>}
          {row && !row.missed && !direction && <p className="text-xs">{publicPaperSkipLabel(row.skip_reason)}</p>}
          {row && !row.missed && !direction && !!row.feed_faults?.length && <details className="mt-1 text-xs text-muted-foreground">
            <summary className="min-h-11 cursor-pointer py-3 font-medium">Why data was not fresh</summary>
            <ul className="list-disc space-y-1 pl-4">
              {row.feed_faults.map((fault, index) => <li key={index}>{recordedFeedFaultLabel(fault)}</li>)}
            </ul>
            <p className="mt-1">A fast response does not mean a new trade occurred. These are recorded trade times, not official settlement prices.</p>
          </details>}
        </li>;
      })}
    </ol>
    {closed && <PairedCheckpointChart key={windowKey(window)} rows={rows} asset={asset} window={window} now={now} />}
  </section>;
}

function ClosedWindowBrowser({ asset, windows, rows, now }: {
  asset: AssetId; windows: Window[]; rows: PublicRecord[]; now: number;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const pickedIndex = picked === null ? 0 : windows.findIndex(w => windowKey(w) === picked);
  const index = Math.max(0, pickedIndex);
  const window = windows[index];
  const move = (step: number) => {
    const nextIndex = index + step;
    const next = windows[nextIndex];
    if (next) setPicked(nextIndex === 0 ? null : windowKey(next));
  };

  if (!window) return <p className="text-sm">No closed window in the loaded history.</p>;
  return <div className="grid gap-2">
    {windows.length > 1 && <div role="group" aria-label="Browse closed windows" tabIndex={0}
      className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 focus-visible:outline-2 focus-visible:outline-ring"
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.nativeEvent.isComposing) return;
        if (event.key !== "[" && event.key !== "]") return;
        event.preventDefault();
        move(event.key === "[" ? 1 : -1);
      }}>
      <button type="button" aria-keyshortcuts="[" disabled={index >= windows.length - 1} onClick={() => move(1)}
        className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50">Older window</button>
      <button type="button" aria-keyshortcuts="]" disabled={index === 0} onClick={() => move(-1)}
        className="min-h-11 rounded border border-border px-3 text-sm disabled:opacity-50">Newer window</button>
      <p role="status" className="text-xs text-muted-foreground">
        {pickedIndex < 0 ? "Earlier selection is no longer loaded. Showing the latest. " : ""}
        {index + 1} of {windows.length} recorded windows · <DeskTime ms={window.end}/>
      </p>
    </div>}
    <WindowMarks asset={asset} key={windowKey(window)} window={window} rows={rows} now={now} closed historical={index > 0} />
  </div>;
}

function Scorecard({rows,now}:{rows:PublicRecord[];now:number}) {
  const marks = checkpointScorecard(rows,now);
  return <section aria-label="Checkpoint scorecard" className="space-y-2 border-t pt-3">
    <h4 className="font-medium">Checkpoint scorecard</h4>
    <p className="text-sm text-muted-foreground">Recent saved checks for this asset. Forecasts are research only. The grade uses Kalshi’s official outcome for the same contract, not an exchange’s spot price.</p>
    <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-4">
      {marks.map(m => {
        const recorded = m.forecasts + m.noForecast + m.missed;
        const frequentMisses = m.missed>=3 && m.missed*2>=recorded;
        return <li key={m.minute} className={"min-w-0 rounded border p-2 text-sm"+(frequentMisses?" border-wa/60":"")}>
        <h5 className="font-semibold">Minute {m.minute}</h5>
        {frequentMisses && <p className="my-1 inline-flex rounded border border-wa/50 px-1.5 py-0.5 text-xs text-wa">Frequent recorded misses · {m.missed}/{recorded}</p>}
        <p>{m.graded ? `${m.correct} of ${m.graded} graded forecasts correct` : "No graded forecasts yet"}</p>
        <p className="text-xs text-muted-foreground">{m.forecasts} forecasts · {m.ungraded} ungraded · {m.noForecast} no forecast · {m.missed} missed</p>
        {m.pairs > 0 ? <p className="mt-2 text-xs">Horizon {m.modelRight}/{m.pairs} · Kalshi favorite {m.marketRight}/{m.pairs}</p>
          : <p className="mt-2 text-xs text-muted-foreground">No settled comparison with a Kalshi favorite yet.</p>}
      </li>})}
    </ul>
    <p className="text-xs text-muted-foreground">The favorite comparison only uses on-time forecasts with usable prices saved in the same checkpoint and a verified settlement record. Tied prices aren’t favorites. These are limited counts, not a win rate or a validation result.</p>
  </section>;
}

export function CheckpointTimeline({asset,market,now,marketOnly}:{asset:AssetId;market?:MarketView|undefined;now:number;marketOnly:boolean}) {
  const q = useQuery({
    queryKey:["asset-checkpoints",asset],
    enabled:asset!=="GOLD"&&asset!=="SILVER"&&asset!=="OIL"&&!marketOnly,
    queryFn:()=>asset==="GOLD"||asset==="SILVER"||asset==="OIL"?Promise.resolve([]):getPublicAssetCheckpoints({data:asset}),
    refetchInterval:30_000,
  });
  const {current,closed,relevant,source,ambiguous} = selectCheckpointWindows(asset,market,now,q.data??[]);
  return <section className="desk-card space-y-4" aria-label="Checkpoint progress">
    <h3 className="desk-label">{asset} · recorded checkpoints</h3>
    {marketOnly ? <p className="text-sm">Market data only. Horizon does not record model checkpoints for this asset.</p>
      : q.isPending ? <p role="status">Loading recorded checkpoints…</p>
      : q.isError ? <p role="alert">Checkpoint history unavailable. <button type="button" className="min-h-11 underline" disabled={q.isFetching} onClick={()=>void q.refetch()}>{q.isFetching ? "Retrying…" : "Retry history"}</button></p>
      : <>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <p>History last loaded <DeskTime ms={q.dataUpdatedAt}/>. This is not the capture time.</p>
          <button type="button" className="min-h-11 underline" disabled={q.isFetching} onClick={()=>void q.refetch()}>{q.isFetching ? "Refreshing…" : "Refresh history"}</button>
        </div>
        {current ? <WindowMarks asset={asset} window={current} rows={relevant} now={now} closed={false} source={source}/>
          : <p className="text-sm">{ambiguous ? "Stored records disagree about the current window. Waiting for verified contract metadata." : "No current contract verified or recorded yet."}</p>}
        <ClosedWindowBrowser key={asset} asset={asset} windows={closed} rows={relevant} now={now} />
        <Scorecard rows={relevant} now={now}/>
      </>}
    {!marketOnly && <p className="text-xs text-muted-foreground">Shows the current window and lets you review loaded closed windows. No record isn’t proof of a missed check. A capture or correct call is not a simulated entry.</p>}
    <a className="inline-flex min-h-11 items-center text-sm underline" href={`/desk/track-record?asset=${encodeURIComponent(asset)}`}>See {asset} Results</a>
  </section>;
}
