import { type BenchmarkExportRow, benchmarkCashflow, benchmarkCsv, benchmarkReadout, benchmarkSkipLabel } from "@/lib/desk/benchmark-readout";
import { useQuery } from "@tanstack/react-query";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { NetPaperResult, ResultReadout } from "./ResultReadout";
import { fmtCentralTimestamp, fmtEt } from "@/lib/desk/format";

function dollars(units: number | null) {
  return units == null ? "—" : new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:4}).format(units/10_000);
}

function BenchmarkRow({ row }: { row: BenchmarkExportRow }) {
  return <li className="py-2">
    <strong>{row.asset}</strong>
    <p>{row.side ? `Simulated ${row.side} at ${dollars(row.ask_units)} + ${dollars(row.fee_units)} estimated fee · ${row.official_result ? `Official: ${row.official_result} · ${row.pnl_units === null ? "score unavailable" : `net ${dollars(row.pnl_units)}`}` : "Waiting for official result"}` : row.skip_reason ? `Skipped: ${benchmarkSkipLabel(row.skip_reason)}` : "Incomplete check"}</p>
    {row.ticker && <p className="break-all text-xs text-muted-foreground">{row.ticker}{row.quote_at && ` · quote observed ${fmtEt(Date.parse(row.quote_at))}`}</p>}
  </li>;
}

function BenchmarkWindows({ rows }: { rows: readonly BenchmarkExportRow[] }) {
  const windows = new Map<string, BenchmarkExportRow[]>();
  for (const row of rows.slice(0, 24)) {
    const window = windows.get(row.window_end);
    if (window) window.push(row);
    else windows.set(row.window_end, [row]);
  }
  return <div className="grid gap-3">
    {[...windows].map(([close, checks]) => {
      const skipped = checks.filter(row => row.side === null && row.skip_reason);
      const visible = checks.filter(row => row.side !== null || !row.skip_reason);
      return <section className="rounded-lg border px-3" key={close}>
        <h4 className="border-b py-2 text-sm font-semibold">Closes {fmtCentralTimestamp(Date.parse(close))}</h4>
        {!!visible.length && <ul className="divide-y">{visible.map(row => <BenchmarkRow key={row.series} row={row} />)}</ul>}
        {!!skipped.length && <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm">+ {skipped.length} skipped</summary>
          <ul className="divide-y">{skipped.map(row => <BenchmarkRow key={row.series} row={row} />)}</ul>
        </details>}
      </section>;
    })}
  </div>;
}

export function MarketFavoriteResults({ compact = false, asset = null }: { compact?: boolean; asset?: string | null } = {}) {
  const q = useQuery({ queryKey:["market-favorite-paper"],queryFn:() => getPublicMarketFavorite(),refetchInterval:60_000,retry:1 });
  if (q.data?.active === false && !compact && !q.isError) return null;
  const {rows,pending,skipped,settled,wins,losses,netUnits,incomplete,reasons} = benchmarkReadout(q.data?.rows ?? [],asset);
  const net = settled ? netUnits/10_000 : null;
  const flow = !compact ? benchmarkCashflow(rows,settled) : null;
  const payoff = flow ? rows.reduce((totals, row) => {
    if ((row.side === "YES" || row.side === "NO") && !row.skip_reason &&
        (row.official_result === "YES" || row.official_result === "NO") && Number.isSafeInteger(row.pnl_units)) {
      const pnl = row.pnl_units!;
      if (pnl > 0) totals.gain += pnl;
      if (pnl < 0) totals.loss += pnl;
    }
    return totals;
  }, { gain: 0, loss: 0 }) : null;
  const exportBenchmark = () => {
    const url = URL.createObjectURL(new Blob([benchmarkCsv(rows)],{type:"text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = `horizon-market-favorite-${asset ?? "all"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (compact) return <section aria-label="Market-favorite results">
    <h3>Market favorite</h3>
    <p className="decision-muted">A separate baseline based on Kalshi prices. Up to 500 checks.</p>
    {q.isPending ? <p role="status">Loading benchmark…</p> : q.isError ? <p role="alert">Benchmark unavailable.</p>
      : q.data?.active === false ? <p>Benchmark isn’t active.</p>
      : <ResultReadout settled={settled} waiting={pending} skipped={skipped} net={net} precision={4} />}
  </section>;
  return <section className="terminal-panel p-4 space-y-3" aria-label="Market-favorite paper benchmark">
    <h3 className="text-lg font-semibold">Market-favorite paper benchmark</h3>
    <p className="text-sm font-medium">{asset ?? "All assets"}</p>
    <p>One simulated contract per eligible window, picked by the higher midpoint between the bid and ask. Entry uses the observed asking price and estimated fees, never more than $1 total. This is separate from Horizon’s model, and does not prove a real order would have filled.</p>
    {q.isPending ? <p>Loading benchmark results…</p> : q.isError ? <p>Benchmark unavailable. <button type="button" onClick={()=>void q.refetch()}>Retry</button></p> : rows.length === 0 ? <p>No benchmark checks for {asset ?? "any asset"} in the loaded history.</p> : <>
      <p>{rows.length} latest recorded checks · {wins} won · {losses} lost · {settled-wins-losses} break-even · {pending} waiting · {skipped} skipped.</p>
      <NetPaperResult net={net} precision={4} />
      {payoff && <dl className="instrument-payoff" aria-label="Average simulated result after costs">
        <div><dt>Average gain</dt><dd className="desk-num text-up">{wins ? `+${dollars(payoff.gain / wins)}` : "—"}</dd></div>
        <div><dt>Average loss</dt><dd className="desk-num text-dn">{losses ? `−${dollars(-payoff.loss / losses)}` : "—"}</dd></div>
      </dl>}
      {flow && <p className="text-sm text-muted-foreground">Settled only: {dollars(flow.payout)} gross payout − {dollars(flow.cost)} in simulated prices and estimated fees.</p>}
      {settled > 0 && !flow && <p role="status" className="text-sm text-muted-foreground">Some settled rows could not be independently reconciled from saved prices and fees.</p>}
      <button type="button" className="min-h-11 rounded border border-border px-3 text-sm" onClick={exportBenchmark}>Export market-favorite CSV</button>
      {incomplete > 0 && <p className="text-sm text-muted-foreground">{incomplete} incomplete checks excluded from scores.</p>}
      {reasons.length > 0 && <details className="rounded-md border border-border px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Why checks were skipped</summary>
        <ul className="space-y-1 pb-3 text-sm">{reasons.map(([reason,n])=><li key={reason} className="flex justify-between gap-2"><span>{reason}</span><strong>{n}</strong></li>)}</ul>
      </details>}
      <p className="text-sm text-muted-foreground">Showing {Math.min(24,rows.length)} of {rows.length} matching checks, from the latest 500 across all assets.</p>
      <BenchmarkWindows rows={rows} />
    </>}
  </section>;
}
