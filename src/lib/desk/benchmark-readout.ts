type BenchmarkCheck = {
  asset: string;
  side: string | null;
  official_result: string | null;
  pnl_units: number | null;
  skip_reason: string | null;
};

const knownReasons: Record<string,string> = {
  "Kalshi quote unavailable or cooling down": "Kalshi quote unavailable or rate-limited",
  "No capture within the paper decision window": "Decision window missed",
  "No unique active 15-minute contract for this window": "No verified active contract",
  "Contract rules or reference price were not verified": "Rules or target not verified",
  "Quote was stale or missing": "Stale or missing quote",
  "Two valid bid/ask pairs were not available": "Incomplete bid and ask prices",
  "No market favorite: midpoints tied": "No favorite: prices tied",
  "Estimated fee unavailable": "Fee estimate unavailable",
  "One contract exceeds $1 including estimated fees": "Estimated cost over the paper cap",
};

export function benchmarkSkipLabel(reason: string) {
  return Object.hasOwn(knownReasons,reason) ? knownReasons[reason]! : "Other recorded reason";
}

// Display only: no resettling, price substitution, or eligibility changes.
export function benchmarkReadout<T extends BenchmarkCheck>(rows: readonly T[], asset: string | null) {
  const scoped = asset === null ? rows : rows.filter(row=>row.asset===asset);
  let settled=0, pending=0, skipped=0, wins=0, losses=0, netUnits=0, incomplete=0;
  const reasons = new Map<string,number>();
  for(const row of scoped) {
    if(row.side===null && row.skip_reason) {
      skipped++;
      const label=benchmarkSkipLabel(row.skip_reason);
      reasons.set(label,(reasons.get(label)??0)+1);
    } else if((row.side==="YES"||row.side==="NO")&&!row.skip_reason) {
      if(row.official_result===null && row.pnl_units===null) pending++;
      else if((row.official_result==="YES"||row.official_result==="NO")&&Number.isSafeInteger(row.pnl_units)) {
        const pnl=row.pnl_units!;
        settled++;
        wins+=Number(pnl>0);
        losses+=Number(pnl<0);
        netUnits+=pnl;
      } else incomplete++;
    } else incomplete++;
  }
  return { rows:scoped, settled, pending, skipped, wins, losses, incomplete, netUnits, reasons:[...reasons].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])) };
}

export type BenchmarkExportRow = BenchmarkCheck & {
  series: string; ticker: string | null; window_end: string; quote_at: string | null;
  ask_units: number | null; fee_units: number | null;
};

function exactUnits(n: number | null): string {
  return n !== null && Number.isSafeInteger(n) ? (n / 10_000).toFixed(4) : "";
}

function settledCashflow(row: BenchmarkExportRow) {
  if ((row.side !== "YES" && row.side !== "NO") || row.skip_reason ||
      (row.official_result !== "YES" && row.official_result !== "NO") ||
      row.ask_units === null || !Number.isSafeInteger(row.ask_units) || row.ask_units <= 0 || row.ask_units >= 10_000 ||
      row.fee_units === null || !Number.isSafeInteger(row.fee_units) || row.fee_units < 0 ||
      row.ask_units + row.fee_units > 10_000) return null;
  const payout = row.side === row.official_result ? 10_000 : 0;
  const cost = row.ask_units + row.fee_units;
  return {payout,cost,net:payout-cost};
}

export function benchmarkCashflow(rows: readonly BenchmarkExportRow[], expectedSettled: number) {
  let settled = 0, payout = 0, cost = 0;
  for (const row of rows) {
    if ((row.side !== "YES" && row.side !== "NO") || row.skip_reason ||
        (row.official_result !== "YES" && row.official_result !== "NO") || !Number.isSafeInteger(row.pnl_units)) continue;
    const flow = settledCashflow(row);
    if (!flow || flow.net !== row.pnl_units) return null;
    settled++; payout += flow.payout; cost += flow.cost;
  }
  return settled > 0 && settled === expectedSettled ? {payout,cost} : null;
}

function csvText(value: string | null) {
  const v = value ?? "";
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(v) ? "'" + v : v;
  return `"${safe.replaceAll('"','""')}"`;
}

/** Describes the selected benchmark rows only. No new provider reads or re-grading. */
export function benchmarkCsv(rows: readonly BenchmarkExportRow[]): string {
  const header = "asset,series,ticker,closes_utc,quote_observed_utc,simulated_side,ask_usd,estimated_fee_usd,official_result,gross_payout_usd,recomputed_net_usd,recorded_net_usd,reconciliation,skip_reason";
  return [header,...rows.map(row=>{
    const f = settledCashflow(row);
    const stored = Number.isSafeInteger(row.pnl_units) ? row.pnl_units : null;
    const reconciliation = f && stored !== null ? (f.net === stored ? "match" : "mismatch") : "";
    return [
      ...[row.asset,row.series,row.ticker,row.window_end,row.quote_at,row.side].map(csvText),
      exactUnits(row.ask_units),exactUnits(row.fee_units),csvText(row.official_result),
      exactUnits(f?.payout ?? null),exactUnits(f?.net ?? null),exactUnits(stored),csvText(reconciliation),
      csvText(row.skip_reason ? benchmarkSkipLabel(row.skip_reason) : null),
    ].join(",");
  })].join("\r\n");
}
