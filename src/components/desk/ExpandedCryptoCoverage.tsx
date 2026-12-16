import { useQuery } from "@tanstack/react-query";
import { getExpandedCryptoMarkets } from "@/lib/desk-data.functions";
import { EXPANDED_SERIES } from "@/lib/desk/expanded-coverage";

export function ExpandedCryptoCoverage({now}:{now:number}) {
  const query=useQuery({queryKey:["expanded-crypto-markets"],queryFn:()=>getExpandedCryptoMarkets(),refetchInterval:30_000,staleTime:15_000});
  return <section className="desk-card space-y-3" aria-label="Expanded crypto market coverage">
    <h3 className="desk-label">Expanded 15-minute crypto coverage</h3>
    <p className="text-sm text-muted-foreground">Official Kalshi snapshots refreshed every 30 seconds while this view is open. Research only — these assets have no validated forecast model or exchange mapping yet. No prediction, alert or order is generated.</p>
    {query.isError && <div role="alert" className="flex flex-wrap items-center gap-3 text-xs text-wa"><p>Expanded market snapshots unavailable.</p><button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="min-h-11 rounded-md border border-border px-3 hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry expanded markets"}</button></div>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {EXPANDED_SERIES.map(({asset,series})=>{
        const row=query.data?.find(item=>item.series===series);
        const observed=row?.status==="observed"&&row.windowEnd!==null&&now<row.windowEnd&&now>=row.observedAt&&now-row.observedAt<=45_000&&!query.isError;
        return <article key={series} className="rounded border p-3 space-y-1">
          <h4 className="font-semibold">{asset} <span className="text-xs text-muted-foreground">{series}</span></h4>
          <p className="text-sm">{observed?"Recent snapshot":query.isPending?"Connecting":row?.status==="unverified"?"No verified current contract":"Unavailable or stale"}</p>
          {observed&&row&&<><p className="text-xs break-all">{row.ticker}</p>
            <p className="text-sm">Target: {row.reference===null?"—":row.reference.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:6})}</p>
            <p className="text-sm">YES ask {row.yesAsk===null?"—":(row.yesAsk*100).toFixed(1)+"¢"} · NO ask {row.noAsk===null?"—":(row.noAsk*100).toFixed(1)+"¢"}</p>
            <p className="text-xs text-muted-foreground">Observed {new Date(row.observedAt).toLocaleTimeString()} · not an executable live quote</p></>}
          <p className="text-xs text-muted-foreground">NO SIGNAL · model validation required</p>
        </article>;
      })}
    </div>
  </section>;
}
