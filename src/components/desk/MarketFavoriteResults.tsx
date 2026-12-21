import { useQuery } from "@tanstack/react-query";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { ResultReadout } from "./ResultReadout";
import { fmtEt } from "@/lib/desk/format";

function dollars(units: number | null) {
  return units == null ? "—" : new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:4}).format(units/10_000);
}

export function MarketFavoriteResults({ compact = false }: { compact?: boolean } = {}) {
  const q = useQuery({ queryKey:["market-favorite-paper"],queryFn:() => getPublicMarketFavorite(),refetchInterval:60_000,retry:1 });
  if (q.data?.active === false && !compact && !q.isError) return null;
  const rows = q.data?.rows ?? [];
  const pending = rows.filter(row=>row.side && row.official_result === null).length;
  const skipped = rows.filter(row=>row.skip_reason !== null).length;
  const settled = rows.filter(row=>row.pnl_units !== null);
  const wins = settled.filter(row=>row.pnl_units!>0).length;
  const losses = settled.filter(row=>row.pnl_units!<0).length;
  const pnl = settled.reduce((sum,row)=>sum+(row.pnl_units??0),0);
  if (compact) return <section aria-label="Market-favorite results">
    <h3>Market favorite</h3>
    <p className="decision-muted">A separate baseline based on Kalshi prices. Up to 500 checks.</p>
    {q.isPending ? <p role="status">Loading benchmark…</p> : q.isError ? <p role="alert">Benchmark unavailable.</p>
      : q.data?.active === false ? <p>Benchmark isn’t active.</p>
      : <ResultReadout settled={settled.length} waiting={pending} skipped={skipped} net={settled.length ? pnl/10_000 : null} />}
  </section>;
  return <section className="terminal-panel p-4 space-y-3" aria-label="Market-favorite paper benchmark">
    <h3 className="text-lg font-semibold">Market-favorite paper benchmark</h3>
    <p>One simulated contract per eligible window, picked by the higher midpoint between the bid and ask. Entry uses the observed asking price and estimated fees, never more than $1 total. This is separate from Horizon’s model, and does not prove a real order would have filled.</p>
    {q.isPending ? <p>Loading benchmark results…</p> : q.isError ? <p>Benchmark unavailable. <button type="button" onClick={()=>void q.refetch()}>Retry</button></p> : rows.length === 0 ? <p>No benchmark windows recorded yet.</p> : <>
      <p>{rows.length} latest recorded checks · {wins} won · {losses} lost · {settled.length-wins-losses} break-even · {pending} waiting · {skipped} skipped. Net after estimated fees: {settled.length?dollars(pnl):"not scored yet"}.</p>
      <p className="text-sm">Latest 24 checks shown below. The summary includes up to 500 recorded checks, not every scheduled window.</p>
      <ul className="divide-y">{rows.slice(0,24).map(row=><li key={`${row.series}:${row.window_end}`} className="py-2">
        <strong>{row.asset}</strong> · closes {fmtEt(Date.parse(row.window_end))}
        <p>{row.side ? `Simulated ${row.side} at ${dollars(row.ask_units)} + ${dollars(row.fee_units)} estimated fee · ${row.official_result ? `Official: ${row.official_result} · net ${dollars(row.pnl_units)}` : "Waiting for official result"}` : `Skipped: ${row.skip_reason}`}</p>
        {row.ticker && <p className="text-sm break-all">{row.ticker}{row.quote_at && ` · quote observed ${fmtEt(Date.parse(row.quote_at))}`}</p>}
      </li>)}</ul>
    </>}
  </section>;
}
