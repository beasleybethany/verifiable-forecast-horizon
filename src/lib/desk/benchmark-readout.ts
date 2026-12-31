type BenchmarkCheck = {
  asset: string;
  side: string | null;
  official_result: string | null;
  pnl_units: number | null;
  skip_reason: string | null;
};

const knownReasons: Record<string,string> = {
  "Kalshi quote unavailable or cooling down": "Kalshi quote unavailable or rate-limited",
  "Kalshi HTTP 429 or active rate-limit cooldown": "Kalshi rate limit (HTTP 429 / cooldown)",
  "Kalshi network unavailable or transport cooldown": "Kalshi network unavailable / cooldown",
  "Kalshi provider HTTP 5xx": "Kalshi server response (HTTP 5xx)",
  "Kalshi provider HTTP 4xx other than 429": "Kalshi rejected request (HTTP 4xx, not 429)",
  "Kalshi market read timed out": "Kalshi market read timed out",
  "Kalshi market read aborted": "Kalshi read aborted",
  "Kalshi response parse failed": "Kalshi response could not be parsed",
  "Benchmark capture failed: unclassified": "Capture failed — unclassified",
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
  yes_bid_units?: number | null; no_bid_units?: number | null; captured_at?: string | null;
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

/** Public observation status, never a claim of an executed or filled order. */
export function benchmarkRecordState(row: BenchmarkCheck) {
  if (row.side === null && row.skip_reason) return "recorded_skip";
  if ((row.side === "YES" || row.side === "NO") && !row.skip_reason) {
    if (row.official_result === null && row.pnl_units === null) return "awaiting_official_result";
    if ((row.official_result === "YES" || row.official_result === "NO") && Number.isSafeInteger(row.pnl_units)) return "settled_simulation";
  }
  return "incomplete_record";
}

// Hypothetical single fill under the standard 1× quadratic taker fee for a
// direct member. Documentation: https://docs.kalshi.com/getting_started/fee_rounding
// First round the trade fee up to $0.000001, then align the total debit up to
// $0.0001. Prices are already represented as integer centicents.
const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;
export function directMemberTakerFeeUnits(askUnits: number | null): number | null {
  if (askUnits === null || !Number.isSafeInteger(askUnits) || askUnits <= 0 || askUnits >= 10_000) return null;
  const ask = BigInt(askUnits);
  const tradeFeeMicros = ceilDiv(7n * ask * (10_000n - ask), 10_000n);
  return Number(ceilDiv(100n * ask + tradeFeeMicros, 100n) - ask);
}

// Only the series whose standard quadratic multiplier was verified as 1× in
// the catalog review; unknown/changed series must not silently inherit it.
const directMemberSeries = new Map([
  ["BTC", "KXBTC15M"], ["ETH", "KXETH15M"], ["SOL", "KXSOL15M"], ["XRP", "KXXRP15M"],
  ["DOGE", "KXDOGE15M"], ["GOLD", "KXGOLD15M"], ["SILVER", "KXSILVER15M"], ["OIL", "KXWTI15M"],
  ["ZEC", "KXZEC15M"], ["HYPE", "KXHYPE15M"], ["BNB", "KXBNB15M"], ["NEAR", "KXNEAR15M"],
]);

/** Display-only fee sensitivity, using exactly the same reconciled cohort,
 * without altering stored prices, outcomes, fees, or the eligibility cap.
 * This is a schedule assumption, not an assertion of actual account charges.
 */
export function benchmarkDirectMemberCounterfactual(rows: readonly BenchmarkExportRow[], expectedSettled: number) {
  if (!benchmarkCashflow(rows, expectedSettled)) return null;
  let settled = 0, fees = 0n, net = 0n;
  const seen = new Set<string>();
  const seenTickers = new Set<string>();
  for (const row of rows) {
    const state = benchmarkRecordState(row);
    if (state === "incomplete_record") return null;
    if (state !== "settled_simulation") continue;
    const flow = settledCashflow(row);
    const close = Date.parse(row.window_end);
    const key = `${row.series}:${close}`;
    const fee = directMemberTakerFeeUnits(row.ask_units);
    if (!flow || flow.net !== row.pnl_units || fee === null ||
        directMemberSeries.get(row.asset) !== row.series ||
        !row.ticker?.startsWith(`${row.series}-`) ||
        !Number.isFinite(close) || seen.has(key) || seenTickers.has(row.ticker)) return null;
    seen.add(key);
    seenTickers.add(row.ticker);
    settled++;
    fees += BigInt(fee);
    net += BigInt(flow.payout) - BigInt(row.ask_units!) - BigInt(fee);
  }
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (settled !== expectedSettled || fees > max || net > max || net < -max) return null;
  return { settled, feeUnits: Number(fees), netUnits: Number(net) };
}

export function benchmarkAssetCoverage(rows: readonly BenchmarkExportRow[]) {
  const counts = new Map<string, { asset: string; checks: number; entries: number; skipped: number; incomplete: number }>();
  for (const row of rows) {
    const c = counts.get(row.asset) ?? {asset:row.asset,checks:0,entries:0,skipped:0,incomplete:0};
    c.checks++;
    const state = benchmarkRecordState(row);
    if (state === "recorded_skip") c.skipped++;
    else if (state === "incomplete_record") c.incomplete++;
    else c.entries++;
    counts.set(row.asset,c);
  }
  return [...counts.values()].sort((a,b)=>a.asset.localeCompare(b.asset));
}

/** Reconcile every settled row before deriving costs, win rates, or drawdown.
 * The midpoint comparison is theoretical, not an executable quote or slippage measurement.
 * Window-close grouping avoids inventing an ordering for simultaneous outcomes.
 */
export function benchmarkAttribution(rows: readonly BenchmarkExportRow[], expectedSettled: number) {
  if (!benchmarkCashflow(rows,expectedSettled)) return null;
  const seen = new Set<string>();
  const settled: {key: string; close: number; net: number; correct: boolean}[] = [];
  let payout=0,ask=0,fees=0,spread=0,spreadN=0,gain=0,loss=0,positive=0,negative=0;
  for (const row of rows) {
    if (benchmarkRecordState(row) !== "settled_simulation") continue;
    const flow = settledCashflow(row);
    const close = Date.parse(row.window_end), key = `${row.series}:${close}`;
    if (!flow || flow.net !== row.pnl_units || !Number.isFinite(close) || seen.has(key)) return null;
    seen.add(key);
    const bid = row.side === "YES" ? row.yes_bid_units : row.no_bid_units;
    if (typeof bid==="number" && Number.isSafeInteger(bid) && bid>0 && bid<=row.ask_units!) {
      spread += (row.ask_units!-bid)/2;
      spreadN++;
    }
    payout+=flow.payout; ask+=row.ask_units!; fees+=row.fee_units!;
    if(flow.net>0){gain+=flow.net;positive++;}
    if(flow.net<0){loss+=flow.net;negative++;}
    settled.push({key,close,net:flow.net,correct:row.side===row.official_result});
  }
  if (settled.length !== expectedSettled) return null;
  const latest=settled.sort((a,b)=>b.close-a.close||a.key.localeCompare(b.key));
  const hitRate=(n:number)=> {
    const sample=latest.slice(0,n);
    return {correct:sample.filter(r=>r.correct).length,n:sample.length};
  };
  const windowNet=new Map<number,number>();
  for (const r of settled) windowNet.set(r.close,(windowNet.get(r.close)??0)+r.net);
  let eq=0,peak=0,drawdown=0;
  for(const [,net] of [...windowNet].sort((a,b)=>a[0]-b[0])){
    eq+=net; peak=Math.max(peak,eq); drawdown=Math.max(drawdown,peak-eq);
  }
  return {payout,ask,fees,net:payout-ask-fees,beforeFee:payout-ask,
    midpointGross:spreadN===expectedSettled?payout-ask+spread:null,
    spreadDrag:spreadN===expectedSettled?spread:null,spreadN,
    avgGain:positive?gain/positive:null,avgLoss:negative?loss/negative:null,
    drawdown,hit30:hitRate(30),hit100:hitRate(100),total:hitRate(expectedSettled)};
}

function csvText(value: string | null) {
  const v = value ?? "";
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(v) ? "'" + v : v;
  return `"${safe.replaceAll('"','""')}"`;
}

/** Describes the selected benchmark rows only. No new provider reads or re-grading. */
export function benchmarkCsv(rows: readonly BenchmarkExportRow[]): string {
  const header = "asset,series,ticker,closes_utc,quote_observed_utc,simulated_side,ask_usd,estimated_fee_usd,official_result,gross_payout_usd,recomputed_net_usd,recorded_net_usd,reconciliation,skip_reason,record_state,check_recorded_utc,yes_bid_usd,no_bid_usd";
  return [header,...rows.map(row=>{
    const f = settledCashflow(row);
    const stored = Number.isSafeInteger(row.pnl_units) ? row.pnl_units : null;
    const reconciliation = f && stored !== null ? (f.net === stored ? "match" : "mismatch") : "";
    return [
      ...[row.asset,row.series,row.ticker,row.window_end,row.quote_at,row.side].map(csvText),
      exactUnits(row.ask_units),exactUnits(row.fee_units),csvText(row.official_result),
      exactUnits(f?.payout ?? null),exactUnits(f?.net ?? null),exactUnits(stored),csvText(reconciliation),
      csvText(row.skip_reason ? benchmarkSkipLabel(row.skip_reason) : null),
      csvText(benchmarkRecordState(row)),csvText(row.captured_at ?? null),exactUnits(row.yes_bid_units ?? null),exactUnits(row.no_bid_units ?? null),
    ].join(",");
  })].join("\r\n");
}
