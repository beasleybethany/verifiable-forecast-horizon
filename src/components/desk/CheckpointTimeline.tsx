import { useQuery } from "@tanstack/react-query";
import { getPublicAssetCheckpoints } from "@/lib/desk-data.functions";
import { MARKS } from "@/lib/desk/forecast";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

type Window = { ticker: string; start: number; end: number };
const minutes = MARKS as readonly number[];
const MS = 60_000;

function validWindow(w: Window, now: number) {
  return !!w.ticker && Number.isSafeInteger(w.start) && Number.isSafeInteger(w.end) && w.end - w.start === 15 * MS && w.start <= now;
}

function selectCheckpointWindows(asset: string, market: MarketView | undefined, now: number, rows: PublicRecord[]) {
  const relevant = rows.filter(r=>r.asset===asset && r.kind==="prediction" && minutes.includes(r.minute));
  const active = new Map<string,Window>();
  const closed = new Map<string,Window>();
  for (const r of relevant) {
    const w={ticker:r.ticker,start:Date.parse(r.window_start),end:Date.parse(r.window_end)};
    if (validWindow(w,now)) (w.end<=now?closed:active).set(w.ticker,w);
  }
  const live = market?.asset===asset && market.mappingVerified
    ? {ticker:market.ticker,start:market.windowStart,end:market.windowEnd} : undefined;
  const reportedLive = live && validWindow(live,now) && live.end>now ? live : undefined;
  const recordedLive = active.size===1 ? [...active.values()][0] : undefined;
  return {
    current: reportedLive ?? recordedLive,
    recent: [...closed.values()].sort((a,b)=>b.end-a.end||a.ticker.localeCompare(b.ticker))[0],
    relevant,
  };
}

function WindowMarks({window,rows,now,closed}:{window:Window;rows:PublicRecord[];now:number;closed:boolean}) {
  return <section className="space-y-2" aria-label={closed ? "Latest recorded closed window" : "Current window checkpoints"}>
    <h4 className="font-medium">{closed ? "Latest recorded closed window" : "Current window"}</h4>
    <p className="text-xs break-all">{window.ticker} · {closed?"Closed":"Closes"} {fmtCentralTimestamp(window.end)}</p>
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {MARKS.map(minute=>{
        const scheduled=window.start+minute*MS;
        const row=rows.filter(item=>item.ticker===window.ticker && item.minute===minute &&
          Date.parse(item.window_start)===window.start && Date.parse(item.window_end)===window.end &&
          Date.parse(item.scheduled_at)===scheduled)
          .reduce<PublicRecord|undefined>((last,item)=>!last||Date.parse(item.captured_at)>Date.parse(last.captured_at)?item:last,undefined);
        const loggedAt=row?Date.parse(row.captured_at):NaN;
        const direction=row?.direction==="UP"||row?.direction==="DOWN"?row.direction:null;
        const scored=direction && (row?.official_result==="YES"||row?.official_result==="NO") &&
          (row.official_direction==="UP"||row.official_direction==="DOWN");
        const label=row?.missed?"Missed: outside 5s grace":direction?(scored?"Scored":"Forecast recorded")
          :row?"Checked; no forecast":now<scheduled?"Scheduled":closed?"Not recorded":"No record yet";
        return <li key={minute} className="rounded border p-2 text-sm">
          <strong>{minute} min</strong><p>{label}</p>
          <p className="text-xs text-muted-foreground">Due {fmtCentralTimestamp(scheduled)}</p>
          {row && Number.isFinite(loggedAt) && <p className="text-xs text-muted-foreground">{row.missed || !direction ? "Logged" : "Captured"} {fmtCentralTimestamp(loggedAt)}
            {row.missed && loggedAt-scheduled>5000 ? ` (+${((loggedAt-scheduled)/1000).toFixed(1)}s)` : ""}</p>}
          {!row?.missed && direction && <p>Call: {direction}{scored ? ` · Official: ${row!.official_direction}` : ""}</p>}
          {row && !row.missed && !direction && row.skip_reason && <p className="text-xs">{row.skip_reason}</p>}
        </li>;
      })}
    </ol>
  </section>;
}

export function CheckpointTimeline({asset,market,now,marketOnly}:{asset:"BTC"|"ETH"|"SOL"|"XRP"|"DOGE"|"GOLD"|"SILVER"|"OIL";market?:MarketView|undefined;now:number;marketOnly:boolean}) {
  const q=useQuery({
    queryKey:["asset-checkpoints",asset],
    enabled:asset!=="GOLD"&&asset!=="SILVER"&&asset!=="OIL"&&!marketOnly,
    queryFn:()=>asset==="GOLD"||asset==="SILVER"||asset==="OIL"?Promise.resolve([]):getPublicAssetCheckpoints({data:asset}),
    refetchInterval:30_000,
  });
  const {current,recent,relevant}=selectCheckpointWindows(asset,market,now,q.data??[]);
  return <section className="desk-card space-y-4" aria-label="Checkpoint progress">
    <h3 className="desk-label">{asset} · recorded checkpoints</h3>
    {marketOnly ? <p className="text-sm">Market data only. Horizon does not record model checkpoints for this asset.</p>
      : q.isPending ? <p role="status">Loading recorded checkpoints…</p>
      : q.isError ? <p role="alert">Checkpoint history unavailable. <button type="button" className="underline" onClick={()=>void q.refetch()}>Retry history</button></p>
      : <>
        {current ? <WindowMarks window={current} rows={relevant} now={now} closed={false}/>
          : <p className="text-sm">No current contract verified or recorded yet.</p>}
        {recent && <WindowMarks window={recent} rows={relevant} now={now} closed/>}
      </>}
    <p className="text-xs text-muted-foreground">These records aren’t live recommendations. Missing records don’t count as missed checks. For simulated entries and official scores, <a className="underline" href="/desk/track-record">see Results</a>.</p>
  </section>;
}
