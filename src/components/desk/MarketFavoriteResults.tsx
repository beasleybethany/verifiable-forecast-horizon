import { benchmarkReadout, benchmarkSkipLabel } from "@/lib/desk/benchmark-readout";
import { useQuery } from "@tanstack/react-query";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { ResultReadout } from "./ResultReadout";
import { fmtEt } from "@/lib/desk/format";

function dollars(units: number | null) {
  return units == null ? "—" : new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:4}).format(units/10_000);
}

export function MarketFavoriteResults({ compact = false, asset = null }: { compact?: boolean; asset?: string | null } = {}) {
  const q = useQuery({ queryKey:["market-favorite-paper"],queryFn:() => getPublicMarketFavorite(),refetchInterval:60_000,retry:1 });
  if (q.data?.active === false && !compact && !q.isError) return null;
  const {rows,pending,skipped,settled,wins,losses,netUnits,incomplete,reasons} = benchmarkReadout(q.data?.rows ?? [],asset);
  if (compact) return <section aria-label="Market-favorite results">
    <h3>Market favorite</h3>
    <p className="decision-muted">A separate baseline based on Kalshi prices. Up to 500 checks.</p>
    {q.isPending ? <p role="status">Loading benchmark…</p> : q.isError ? <p role="alert">Benchmark unavailable.</p>
      : q.data?.active === false ? <p>Benchmark isn’t active.</p>
      : <ResultReadout settled={settled} waiting={pending} skipped={skipped} net={settled ? netUnits/10_000 : null} />}
  </section>;
  return <section className="terminal-panel p-4 space-y-3" aria-label="Market-favorite paper benchmark">
    <h3 className="text-lg font-semibold">Market-favorite paper benchmark</h3>
    <p className="text-sm font-medium">{asset ?? "All assets"}</p>
    <p>One simulated contract per eligible window, picked by the higher midpoint between the bid and ask. Entry uses the observed asking price and estimated fees, never more than $1 total. This is separate from Horizon’s model, and does not prove a real order would have filled.</p>
    {q.isPending ? <p>Loading benchmark results…</p> : q.isError ? <p>Benchmark unavailable. <button type="button" onClick={()=>void q.refetch()}>Retry</button></p> : rows.length === 0 ? <p>No benchmark checks for {asset ?? "any asset"} in the loaded history.</p> : <>
      <p>{rows.length} latest recorded checks · {wins} won · {losses} lost · {settled-wins-losses} break-even · {pending} waiting · {skipped} skipped. Net after estimated fees: {settled?dollars(netUnits):"not scored yet"}.</p>
      {incomplete > 0 && <p className="text-sm text-muted-foreground">{incomplete} incomplete checks excluded from scores.</p>}
      {reasons.length > 0 && <details className="rounded-md border border-border px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Why checks were skipped</summary>
        <ul className="space-y-1 pb-3 text-sm">{reasons.map(([reason,n])=><li key={reason} className="flex justify-between gap-2"><span>{reason}</span><strong>{n}</strong></li>)}</ul>
      </details>}
      <p className="text-sm text-muted-foreground">Showing {Math.min(24,rows.length)} of {rows.length} matching checks, from the latest 500 across all assets.</p>
      <ul className="divide-y">{rows.slice(0,24).map(row=><li key={`${row.series}:${row.window_end}`} className="py-2">
        <strong>{row.asset}</strong> · closes {fmtEt(Date.parse(row.window_end))}
        <p>{row.side ? `Simulated ${row.side} at ${dollars(row.ask_units)} + ${dollars(row.fee_units)} estimated fee · ${row.official_result ? `Official: ${row.official_result} · ${row.pnl_units===null?"score unavailable":`net ${dollars(row.pnl_units)}`}` : "Waiting for official result"}` : row.skip_reason ? `Skipped: ${benchmarkSkipLabel(row.skip_reason)}` : "Incomplete check"}</p>
        {row.ticker && <p className="text-sm break-all">{row.ticker}{row.quote_at && ` · quote observed ${fmtEt(Date.parse(row.quote_at))}`}</p>}
      </li>)}</ul>
    </>}
  </section>;
}
