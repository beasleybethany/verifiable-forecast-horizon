import { MARKS } from "./forecast";
import { PAPER_ENTRY_MINUTE } from "./paper-schedule";
import { hasRecordedPosition, publicPaperSkipLabel, recordedPaperPnl, type PublicRecord } from "./public-research";

export type PaperRecord = Pick<PublicRecord,"kind"|"minute"|"ticker"|"window_start"|"captured_at"|"missed"|"signal"|"side"|"entry_price"|"fees"|"net_pnl"|"official_result"|"skip_reason">;

export function summarizePaper(rows: readonly PaperRecord[]) {
  const isAutomaticPaper = (row: PaperRecord) => row.kind === "paper" && row.minute === PAPER_ENTRY_MINUTE;
  const isCheckpoint = (row: PaperRecord) => row.kind === "prediction" && MARKS.includes(row.minute as (typeof MARKS)[number]);
  const windowKey = (row: PaperRecord) => `${row.ticker}:${row.window_start}`;
  // A paper trade exists only when the checkpoint actually recorded an ENTER
  // signal and a complete position (side, entry price and fees). The settlement
  // writer only computes net_pnl for that complete position; mirror that contract
  // here so legacy or malformed rows cannot inflate the trade denominator.
  const completeEntries = rows.filter(r => (isCheckpoint(r) || isAutomaticPaper(r)) && hasRecordedPosition(r));
  const entryKey = (r: PaperRecord) => `${windowKey(r)}:${r.minute}`;
  const resolvedEntries = new Set(completeEntries.filter(r => r.official_result !== "PENDING").map(entryKey));
  const pendingPaper = new Set(completeEntries.filter(r => r.official_result === "PENDING" && !resolvedEntries.has(entryKey(r))).map(entryKey)).size;
  const paperChecks = new Map<string, PaperRecord>();
  for (const r of rows.filter(isAutomaticPaper)) {
    const key = entryKey(r);
    const previous = paperChecks.get(key);
    if (!previous || Date.parse(r.captured_at) > Date.parse(previous.captured_at)) paperChecks.set(key, r);
  }
  const paperMissed = [...paperChecks.values()].filter(r => r.missed).length;
  const skips = [...paperChecks.values()].filter(r => !r.missed && !hasRecordedPosition(r));
  const skipCounts = new Map<string, number>();
  for (const row of skips) {
    const reason = publicPaperSkipLabel(row.skip_reason);
    skipCounts.set(reason, (skipCounts.get(reason) ?? 0) + 1);
  }
  const paperSkipReasons = [...skipCounts].map(([reason, count]) => ({reason, count}))
    .sort((a,b) => b.count - a.count || a.reason.localeCompare(b.reason));
  const eligibleTradeRows = completeEntries.filter(r => recordedPaperPnl(r) !== null);
  // Count one final settled paper position per contract/checkpoint. Retries or
  // duplicate captures must not inflate trade count, win rate, or aggregate PnL.
  const latestTrades = new Map<string, PaperRecord>();
  for (const row of eligibleTradeRows) {
    const key = `${windowKey(row)}:${row.minute}`;
    const previous = latestTrades.get(key);
    if (!previous || Date.parse(row.captured_at) > Date.parse(previous.captured_at)) latestTrades.set(key, row);
  }
  const tradeRows = [...latestTrades.values()];
  const trades = tradeRows.length;
  const tradeWins = tradeRows.filter((r) => r.net_pnl! > 0).length;
  const paper = tradeRows.reduce((sum, r) => sum + r.net_pnl!, 0);
  return {
    paper,
    trades,
    tradeWins,
    pendingPaper,
    paperChecks: paperChecks.size,
    paperMissed,
    paperSkipped: skips.length,
    paperSkipReasons,
    tradeLosses: tradeRows.filter(r => r.net_pnl! < 0).length,
    tradeBreakEven: tradeRows.filter(r => r.net_pnl === 0).length,
    tradeWinRate: trades ? tradeWins / trades : null,
  };
}
