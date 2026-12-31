import { type BenchmarkExportRow, benchmarkAssetCoverage, benchmarkAttribution, benchmarkCashflow, benchmarkCsv, benchmarkDirectMemberCounterfactual, benchmarkReadout, benchmarkSkipLabel } from "@/lib/desk/benchmark-readout";
import { useQuery } from "@tanstack/react-query";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { BenchmarkVisuals } from "./BenchmarkVisuals";
import { NetPaperResult, ResultReadout } from "./ResultReadout";
import { fmtCentralTimestamp, fmtEt } from "@/lib/desk/format";
import { ASSETS } from "@/lib/desk/assets";
import { EXPANDED_SERIES, ADDITIONAL_SERIES } from "@/lib/desk/expanded-coverage";

const benchmarkSeries = ASSETS.length + EXPANDED_SERIES.length;
const catalogSeries = benchmarkSeries + ADDITIONAL_SERIES.length;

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
  const attribution = !compact ? benchmarkAttribution(rows,settled) : null;
  const counterfactual = !compact ? benchmarkDirectMemberCounterfactual(rows, settled) : null;
  const coverage = !compact ? benchmarkAssetCoverage(rows) : [];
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
    <p className="decision-muted">A separate simulated baseline based on Kalshi prices. {benchmarkSeries} scheduled series, up to 500 recent checks.</p>
    {q.isPending ? <p role="status">Loading benchmark…</p> : q.isError ? <p role="alert">Benchmark unavailable.</p>
      : q.data?.active === false ? <p>Benchmark isn’t active.</p>
      : <ResultReadout settled={settled} waiting={pending} skipped={skipped} net={net} precision={4} />}
  </section>;
  return <section className="terminal-panel p-4 space-y-3" aria-label="Market-favorite paper benchmark">
    <h3 className="text-lg font-semibold">Market-favorite paper benchmark</h3>
    <p className="text-sm font-medium">{asset ?? `All ${benchmarkSeries} benchmark assets`}</p>
    <p className="text-sm text-muted-foreground">{benchmarkSeries} of {catalogSeries} listed series have scheduled benchmark checks. The remaining {catalogSeries-benchmarkSeries} are market observations only; absent results are not losses.</p>
    <p>One simulated contract per eligible window, picked by the higher midpoint between the bid and ask. Entry uses the observed asking price and estimated fees, never more than $1 total. This is separate from Horizon’s model, and does not prove a real order would have filled.</p>
    {q.isPending ? <p>Loading benchmark results…</p> : q.isError ? <p>Benchmark unavailable. <button type="button" onClick={()=>void q.refetch()}>Retry</button></p> : rows.length === 0 ? <p>No benchmark checks for {asset ?? "any asset"} in the loaded history.</p> : <>
      <p>{rows.length} latest recorded checks · {settled} settled · {pending} waiting · {skipped} skipped.</p>
      <NetPaperResult net={net} precision={4} />
      <p className="text-sm">{wins} positive net · {losses} negative net · {settled-wins-losses} break-even after estimated fees.</p>
      {attribution && <p className="text-sm">Correct favorite direction: {attribution.total.correct}/{attribution.total.n} ({(100*attribution.total.correct/attribution.total.n).toFixed(1)}%). Directional correctness is not profitability.</p>}
      {flow && <p className="text-xs text-muted-foreground">{settled}/{settled} settled records independently reconciled from saved asks, fees and official outcomes.</p>}
      {settled > 0 && !flow && <p role="alert" className="text-sm text-wa">Stored ledger total only — independent reconciliation failed. Do not rely on this as verified performance.</p>}
      {settled > 0 && <section className="rounded-md border border-border p-3 space-y-1" aria-label="Hypothetical direct-member rounding">
        <h4 className="text-sm font-semibold">Hypothetical direct-member rounding</h4>
        {counterfactual ? <>
          <p className="desk-num">Parallel simulated net: <strong>{counterfactual.netUnits < 0 ? "−" : counterfactual.netUnits > 0 ? "+" : ""}${(Math.abs(counterfactual.netUnits)/10_000).toFixed(4)}</strong></p>
          <p className="text-sm">Hypothetical fees: ${(counterfactual.feeUnits/10_000).toFixed(4)} · {counterfactual.settled} reconciled settled simulations.</p>
        </> : <p className="text-sm">Unavailable: settlement records or supported fee assumptions could not be reconciled.</p>}
        <p className="decision-muted">Same saved asking prices and outcomes, with the standard 7% quadratic taker fee (1× multiplier) and $0.0001 direct-member balance rounding, assuming one fill of one contract. Not actual fills or account charges. Recorded estimated costs, results and eligibility above are unchanged.</p>
      </section>}
      {attribution && <dl className="instrument-payoff" aria-label="Average simulated result after costs">
        <div><dt>Average gain</dt><dd className="desk-num text-up">{attribution.avgGain !== null ? `+${dollars(attribution.avgGain)}` : "—"}</dd></div>
        <div><dt>Average loss</dt><dd className="desk-num text-dn">{attribution.avgLoss !== null ? `−${dollars(-attribution.avgLoss)}` : "—"}</dd></div>
      </dl>}
      {flow && <p className="text-sm text-muted-foreground">Settled only: {dollars(flow.payout)} gross payout − {dollars(flow.cost)} in simulated prices and estimated fees.</p>}
      {settled > 0 && !flow && <p role="status" className="text-sm text-muted-foreground">Some settled rows could not be independently reconciled from saved prices and fees.</p>}
      {attribution && <details className="rounded-md border border-border px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Costs, hit rate and drawdown</summary>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 pb-2 text-sm">
          <dt>Result at saved asking prices, before fees</dt><dd>{dollars(attribution.beforeFee)}</dd>
          <dt>Estimated fees</dt><dd>{dollars(attribution.fees)}</dd>
          <dt>Net result after estimated fees</dt><dd>{dollars(attribution.net)}</dd>
          <dt>Theoretical midpoint result</dt><dd>{dollars(attribution.midpointGross)}</dd>
          <dt>Estimated ask-to-midpoint cost</dt><dd>{dollars(attribution.spreadDrag)}</dd>
          <dt>Average positive net outcome</dt><dd>{dollars(attribution.avgGain)}</dd>
          <dt>Average negative net outcome</dt><dd>{dollars(attribution.avgLoss)}</dd>
          <dt>Maximum drawdown by window close</dt><dd>{dollars(attribution.drawdown)}</dd>
          <dt>Correct favorite direction</dt><dd>{attribution.total.correct}/{attribution.total.n}</dd>
          <dt>Last up to 30 settled directions</dt><dd>{attribution.hit30.correct}/{attribution.hit30.n}</dd>
          <dt>Last up to 100 settled directions</dt><dd>{attribution.hit100.correct}/{attribution.hit100.n}</dd>
        </dl>
        <p className="decision-muted pb-3">Midpoint comparison is hypothetical; not a measured fill or slippage. Bid coverage: {attribution.spreadN}/{settled}. Rolling counts use close time, then series to break ties. Drawdown groups simultaneous closes. Directional correctness is not profit; correlated windows and limited loaded history do not establish a reliable advantage.</p>
      </details>}
      {coverage.length > 0 && <details className="rounded-md border border-border px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Recorded coverage by asset</summary>
        <ul className="space-y-2 pb-3 text-sm">{coverage.map(c=><li key={c.asset}><strong>{c.asset}</strong> · {c.entries}/{c.checks} simulated entries · {c.skipped} recorded skips{c.incomplete > 0 && ` · ${c.incomplete} incomplete`}{c.entries === 0 && " · No simulated entry"}</li>)}</ul>
        <p className="decision-muted pb-3">All recorded checks remain visible. A recorded skip is not a missing row or simulated loss. Coverage is limited to the loaded history.</p>
      </details>}
      <BenchmarkVisuals key={asset ?? "all"} rows={rows} asset={asset} />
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
