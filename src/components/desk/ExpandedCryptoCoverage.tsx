import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getExpandedMarketGroup } from "@/lib/desk-data.functions";
import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { COVERAGE_GROUP_IDS, COVERAGE_GROUPS, expandedReadsPaused, type CoverageGroup } from "@/lib/desk/expanded-coverage";
import { type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { fmtCentralTimestamp, fmtClock, fmtTarget } from "@/lib/desk/format";
import { displayProbability, probabilityLabel, marketImpliedLean } from "@/lib/desk/observatory-display";
import { currentContract } from "./CurrentDecision";

const groupLabels: Record<CoverageGroup,string> = {
  existing: "Additional crypto",
  crypto: "ADA, BCH & TON",
  metals: "Copper, platinum & palladium",
  commodities: "Natural gas, Brent & coffee",
};

/** One independent research projection per modeled asset. No extra market reads or writes. */
export function CoreAssetForecasts({markets, forecasts, quotesUsable, now, onSelect}: {
  markets: readonly MarketView[];
  forecasts: Partial<Record<AssetId, ForecastResult>>;
  quotesUsable: boolean;
  now: number;
  onSelect: (asset: AssetId) => void;
}) {
  return <section className="desk-card space-y-3" aria-label="Individual 15-minute forecasts">
    <h3 className="desk-label">Individual 15-minute forecasts</h3>
    <p className="text-sm text-muted-foreground">One settlement estimate per asset. Research estimates are not qualified signals unless all existing checks pass.</p>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {ASSETS.map(asset => {
        const m = markets.find(row => row.asset === asset.id);
        const f = forecasts[asset.id];
        const current = quotesUsable && currentContract(m,now,"Fresh");
        const p = displayProbability(f?.pUp ?? null, current && asset.kind === "crypto" && !!f && f.quality !== "LOW");
        const lean=current && m ? marketImpliedLean(m.yesAsk,m.noAsk,m.yesDirection,m.fetchedAt,now):null;
        const label = p === null ? "WAIT · No estimate" : probabilityLabel(p) === "50.0%" ? "No clear direction · 50.0% UP" : (p > .5 ? "UP" : "DOWN") + " · " + probabilityLabel(Math.max(p,1-p));
        return <article key={asset.id} className="min-w-0 rounded border border-border p-3 space-y-1" aria-label={asset.label}>
          <button type="button" className="min-h-11 min-w-11 text-left font-semibold underline" onClick={()=>onSelect(asset.id)}>{asset.id === "OIL" ? "WTI OIL" : asset.label}</button>
          <p className="text-sm font-semibold">{label}</p>
          <p className="text-xs text-muted-foreground">{asset.kind === "commodity" ? "Market data only · No independent Horizon model" : p === null ? "No signal · Waiting for verified inputs" : f?.modelValidated ? "Model estimate · Not a trade instruction" : "Research guess only · Model not validated"}</p>
          {lean && <p className="text-xs text-muted-foreground">Kalshi-implied (not a model): {lean}</p>}
          {current && m && <><p className="text-xs break-all">{m.ticker}</p><p className="text-xs">Official target: {fmtTarget(m.reference,asset.decimals,m.targetReference)} · {fmtClock(m.windowEnd-now)} left</p></>}
        </article>;
      })}
    </div>
  </section>;
}

export function ExpandedCryptoCoverage({now,open,primaryPaused}:{now:number;open:boolean;primaryPaused:boolean}) {
  const [group,setGroup] = useState<CoverageGroup | null>(null);
  const paused=primaryPaused||expandedReadsPaused(now);
  const query=useQuery({enabled:open&&!paused&&group!==null,refetchIntervalInBackground:false,retry:false,queryKey:["expanded-single-markets",group],queryFn:()=>getExpandedMarketGroup({data:{group:group!}}),refetchInterval:30_000,staleTime:15_000});
  return <section className="desk-card space-y-3" aria-label="Expanded crypto and commodity market coverage">
    <h3 className="desk-label">All additional individual 15-minute markets</h3>
    <p className="text-sm text-muted-foreground">13 additional series. Select a group to check current Kalshi contracts. These are read-only observations; independent models are not validated for these assets. No prediction, alert or order is generated.</p>
    {paused && <p role="status" className="text-xs text-muted-foreground">Expanded reads paused to prioritize core market data.</p>}
    {query.isError && !paused && open && <div role="alert" className="flex flex-wrap items-center gap-3 text-xs text-wa"><p>Expanded market snapshots unavailable.</p><button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="min-h-11 rounded-md border border-border px-3 hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry selected group"}</button></div>}
    {COVERAGE_GROUP_IDS.map(id=><div key={id} className="space-y-2">
      <button type="button" aria-pressed={group===id} onClick={()=>setGroup(id)} className="min-h-11 min-w-11 w-full text-left rounded border border-border px-3 text-sm font-medium">{group===id?"Selected: ":"Check "}{groupLabels[id]}</button>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {COVERAGE_GROUPS[id].map(({asset,series})=>{
          const row=group===id?query.data?.find(item=>item.series===series):undefined;
          const recent=!paused&&open&&row?.status==="observed"&&row.windowEnd!==null&&now<row.windowEnd&&now>=row.observedAt&&now-row.observedAt<=45_000&&!query.isError;
          const lean=recent&&row ? marketImpliedLean(row.yesAsk,row.noAsk,row.yesDirection,row.observedAt,now):null;
          const noCurrent=!paused&&open&&row?.status==="no-current"&&now>=row.observedAt&&now-row.observedAt<=45_000&&!query.isError;
          return <article key={series} className="min-w-0 rounded border border-border p-3 space-y-1" aria-label={asset}>
            <h4 className="font-semibold">{asset} <span className="text-xs text-muted-foreground break-all">{series}</span></h4>
            <p className="text-sm font-semibold">WAIT · No estimate</p>
            <p className="text-xs text-muted-foreground">Independent model unavailable</p>
            {lean && <p className="text-xs text-muted-foreground">Kalshi-implied (not a model): {lean}</p>}
            <p className="text-sm">{recent?"Recent official contract snapshot":noCurrent?"No open contract returned":paused||row?.status==="paused"?"Paused":group!==id?"Select group to check":!open?"Not checked":query.isPending?"Connecting":row?.status==="unverified"?"No verified current contract":"Unavailable or stale"}</p>
            {recent&&row&&<><p className="text-xs break-all">{row.ticker}</p>
              <p className="text-sm">Observed target: {row.reference===null?"—":row.reference.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:6})}</p>
              <p className="text-xs text-muted-foreground">Observed {fmtCentralTimestamp(row.observedAt)} · not a live price</p></>}
          </article>;
        })}
      </div>
    </div>)}
  </section>;
}
