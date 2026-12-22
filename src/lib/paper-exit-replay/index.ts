// Historical simulated results only. No network, order calls, or production imports.
type Side = "yes" | "no";
type Policy = "tail" | "ev" | "buffered";
type Units = bigint; // $0.0001, signed for P&L
const payoutPerContract = 10_000n;
const windowMs = 900_000;
export const paperExitMarks = [720, 780, 825, 855, 880] as const;

export interface OfficialResult {
  ticker: string;
  closeMs: number;
  outcome: Side;
  finalized: boolean;
  official: boolean;
}

export interface ReplayEntry {
  id: string;
  ticker: string;
  closeMs: number;
  enteredMs: number;
  side: Side;
  quantity: number; // Whole contracts in this experiment; no rounding of fractional sizes.
  entryCostUnits: Units; // Ledger cost, already including entry fee.
  result: OfficialResult | null;
}

export interface ReplayQuote {
  ticker: string;
  closeMs: number;
  markSeconds: number;
  observedMs: number;
  receivedMs: number;
  yesBidUnits: Units;
  yesAskUnits: Units;
  // Displayed depth at the actual side's best bid. No assumed quantities.
  yesBidSize: number;
  noBidSize: number;
  exitFeeUnits: Units; // Explicit scenario fee for this side, bid and full quantity.
  feeQuantity: number;
  feeSide: Side;
  feeBidUnits: Units;
  probability: { pYesBps: number; availableMs: number; validated: boolean } | null;
}

interface Candidate {
  mark: number;
  bid: Units;
  net: Units;
  holdEVUnits: Units;
  remainingSeconds: number;
}

type Row = {
  entryId: string;
  closeMs: number;
  status: "INVALID_ENTRY" | "PENDING" | "UNSCORABLE" | "PARTIAL" | "COMPLETE";
  expected: number;
  usable: number;
  issues: string[];
  hold: Units | null;
  comparison: Record<Policy, { net: Units; exitMark: number | null }> | null;
};

const cleanTime = (ms: number) => Number.isSafeInteger(ms) && ms >= 0;
const validQuantity = (n: number) => Number.isSafeInteger(n) && n > 0;
const validPrice = (p: Units) => typeof p === "bigint" && p > 0n && p < payoutPerContract;
const policies: Policy[] = ["tail", "ev", "buffered"];

export function replayPaperExit(entry: ReplayEntry, quotes: readonly ReplayQuote[]): Row {
  const row: Row = {
    entryId: entry.id,
    closeMs: entry.closeMs,
    status: "INVALID_ENTRY",
    expected: 0,
    usable: 0,
    issues: [],
    hold: null,
    comparison: null,
  };
  const start = entry.closeMs - windowMs;
  if (
    !entry.id ||
    !entry.ticker ||
    !cleanTime(start) ||
    !cleanTime(entry.enteredMs) ||
    entry.enteredMs < start ||
    entry.enteredMs >= entry.closeMs ||
    !validQuantity(entry.quantity) ||
    typeof entry.entryCostUnits !== "bigint" ||
    entry.entryCostUnits <= 0n ||
    (entry.side !== "yes" && entry.side !== "no")
  )
    return row;

  const marks = paperExitMarks.filter((mark) => start + mark * 1000 > entry.enteredMs);
  row.expected = marks.length;
  const result = entry.result;
  if (
    !result?.official ||
    !result.finalized ||
    result.ticker !== entry.ticker ||
    result.closeMs !== entry.closeMs ||
    (result.outcome !== "yes" && result.outcome !== "no")
  ) {
    row.status = "PENDING";
    row.issues.push("NO_MATCHING_FINAL_OFFICIAL_RESULT");
    return row;
  }

  const qty = BigInt(entry.quantity);
  row.hold = (result.outcome === entry.side ? qty * payoutPerContract : 0n) - entry.entryCostUnits;
  const candidates: Candidate[] = [];
  for (const mark of marks) {
    const decisionMs = start + mark * 1000;
    const matching = quotes.filter(
      (q) => q.markSeconds === mark && q.ticker === entry.ticker && q.closeMs === entry.closeMs,
    );
    const q = matching[0];
    const skip = (reason: string) => row.issues.push(mark + ":" + reason);
    if (!q || matching.length !== 1) {
      skip(q ? "DUPLICATE" : "MISSING");
      continue;
    }
    if (
      !cleanTime(q.observedMs) ||
      !cleanTime(q.receivedMs) ||
      q.observedMs <= entry.enteredMs ||
      q.observedMs > q.receivedMs ||
      q.receivedMs > decisionMs ||
      decisionMs - q.observedMs > 6000
    ) {
      skip("STALE_OR_NONCAUSAL_QUOTE");
      continue;
    }
    if (
      !validPrice(q.yesBidUnits) ||
      !validPrice(q.yesAskUnits) ||
      q.yesBidUnits >= q.yesAskUnits
    ) {
      skip("NO_TWO_SIDED_BOOK");
      continue;
    }

    const bid = entry.side === "yes" ? q.yesBidUnits : payoutPerContract - q.yesAskUnits;
    const size = entry.side === "yes" ? q.yesBidSize : q.noBidSize;
    if (!Number.isFinite(size) || size < entry.quantity) {
      skip("INSUFFICIENT_DEPTH");
      continue;
    }
    const gross = bid * qty;
    if (
      q.feeSide !== entry.side ||
      q.feeBidUnits !== bid ||
      q.feeQuantity !== entry.quantity ||
      typeof q.exitFeeUnits !== "bigint" ||
      q.exitFeeUnits < 0n ||
      q.exitFeeUnits > gross
    ) {
      skip("NO_MATCHING_FEE_ESTIMATE");
      continue;
    }
    const prob = q.probability;
    if (
      !prob?.validated ||
      !Number.isInteger(prob.pYesBps) ||
      prob.pYesBps < 0 ||
      prob.pYesBps > 10_000 ||
      !cleanTime(prob.availableMs) ||
      prob.availableMs < q.receivedMs ||
      prob.availableMs > decisionMs
    ) {
      skip("NO_CAUSAL_VALIDATED_PROBABILITY");
      continue;
    }
    const pSide = entry.side === "yes" ? prob.pYesBps : 10_000 - prob.pYesBps;
    candidates.push({
      mark,
      bid,
      net: gross - q.exitFeeUnits,
      holdEVUnits: BigInt(pSide) * qty,
      remainingSeconds: 900 - mark,
    });
  }

  row.usable = candidates.length;
  row.status = !row.usable ? "UNSCORABLE" : row.usable < row.expected ? "PARTIAL" : "COMPLETE";
  if (!marks.length) row.issues.push("NO_PLANNED_POST_ENTRY_MARKS");
  if (row.status !== "COMPLETE") return row;
  const hold = row.hold;
  const run = (policy: Policy) => {
    for (const c of candidates) {
      const tail = c.bid >= 9400n && c.net > entry.entryCostUnits;
      // Predeclared illustrative buffer: 4pp with >60s left, 2pp otherwise.
      const buffer = policy === "buffered" ? qty * (c.remainingSeconds > 60 ? 400n : 200n) : 0n;
      if (tail || (policy !== "tail" && c.net > c.holdEVUnits + buffer)) {
        return { net: c.net - entry.entryCostUnits, exitMark: c.mark };
      }
    }
    return { net: hold, exitMark: null };
  };
  return { ...row, comparison: { tail: run("tail"), ev: run("ev"), buffered: run("buffered") } };
}

export function summarizePaperExit(rows: readonly Row[]) {
  if (new Set(rows.map((r) => r.entryId)).size !== rows.length)
    throw new Error("Duplicate entry ID");
  const paired = rows.filter((r) => r.status === "COMPLETE" && r.comparison && r.hold !== null);
  const settledUnpaired = rows.filter((r) => r.hold !== null && !r.comparison);
  const holdSum = (bucket: readonly Row[]) =>
    bucket.reduce((total, row) => total + (row.hold ?? 0n), 0n);
  const pairHold = holdSum(paired);
  return {
    complete: paired.length,
    partial: rows.filter((r) => r.status === "PARTIAL").length,
    unscorable: rows.filter((r) => r.status === "UNSCORABLE").length,
    pending: rows.filter((r) => r.status === "PENDING").length,
    invalid: rows.filter((r) => r.status === "INVALID_ENTRY").length,
    pairedHoldUnits: paired.length ? pairHold : null,
    fullSettledHoldUnits: paired.length + settledUnpaired.length ? holdSum(rows) : null,
    unpairedSettled: settledUnpaired.length,
    unpairedHoldUnits: settledUnpaired.length ? holdSum(settledUnpaired) : null,
    policies: policies.map((policy) => {
      const windows = new Map<number, Units>();
      let net = 0n;
      let exits = 0;
      for (const row of paired) {
        const x = row.comparison![policy];
        net += x.net;
        if (x.exitMark !== null) exits++;
        windows.set(row.closeMs, (windows.get(row.closeMs) ?? 0n) + x.net - row.hold!);
      }
      return {
        policy,
        exits,
        net: paired.length ? net : null,
        delta: paired.length ? net - pairHold : null,
        windowCount: windows.size,
        windowsImproved: [...windows.values()].filter((v) => v > 0n).length,
        windowsWorsened: [...windows.values()].filter((v) => v < 0n).length,
      };
    }),
  };
}
