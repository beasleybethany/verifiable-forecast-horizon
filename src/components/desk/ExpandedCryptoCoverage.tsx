import { useQuery } from "@tanstack/react-query";
import { getExpandedCryptoMarkets } from "@/lib/desk-data.functions";
import { EXPANDED_SERIES } from "@/lib/desk/expanded-coverage";

import { expandedReadsPaused } from "@/lib/desk/expanded-coverage";

export function ExpandedCryptoCoverage({now,open,primaryPaused}:{now:number;open:boolean;primaryPaused:boolean}) {
  const paused=primaryPaused||expandedReadsPaused(now);
  const query=useQuery({enabled:open&&!paused,refetchIntervalInBackground:false,retry:false,queryKey:["expanded-crypto-markets"],queryFn:()=>getExpandedCryptoMarkets(),refetchInterval:30_000,staleTime:15_000});
  return <section className="desk-card space-y-3" aria-label="Expanded crypto market coverage">
    <h3 className="desk-label">Expanded 15-minute crypto coverage</h3>
    <p className="text-sm text-muted-foreground">Official Kalshi snapshots refresh while this section is open and core checkpoints are not running. Research-only snapshots, not executable live quotes. No signal: model validation and exchange mapping are required. No prediction, alert or order is generated.</p>
    {paused && <p role="status" className="text-xs text-muted-foreground">Expanded reads paused to prioritize core market data.</p>}
    {query.isError && !paused && open && <div role="alert" className="flex flex-wrap items-center gap-3 text-xs text-wa"><p>Expanded market snapshots unavailable.</p><button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="min-h-11 rounded-md border border-border px-3 hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry expanded markets"}</button></div>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {EXPANDED_SERIES.map(({asset,series})=>{
        const row=query.data?.find(item=>item.series===series);
        const observed=!paused&&open&&row?.status==="observed"&&row.windowEnd!==null&&now<row.windowEnd&&now>=row.observedAt&&now-row.observedAt<=45_000&&!query.isError;
        return <article key={series} className="rounded border p-3 space-y-1">
          <h4 className="font-semibold">{asset} <span className="text-xs text-muted-foreground">{series}</span></h4>
          <p className="text-sm">{observed?"Recent snapshot":paused||row?.status==="paused"?"Paused":!open?"Closed":query.isPending?"Connecting":row?.status==="unverified"?"No verified current contract":"Unavailable or stale"}</p>
          {observed&&row&&<><p className="text-xs break-all">{row.ticker}</p>
            <p className="text-sm">Target: {row.reference===null?"—":row.reference.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:6})}</p>
            <p className="text-sm">YES ask {row.yesAsk===null?"—":(row.yesAsk*100).toFixed(1)+"¢"} · NO ask {row.noAsk===null?"—":(row.noAsk*100).toFixed(1)+"¢"}</p>
            <p className="text-xs text-muted-foreground">Observed {new Date(row.observedAt).toLocaleTimeString()}</p></>}
        </article>;
      })}
    </div>
  </section>;
}
