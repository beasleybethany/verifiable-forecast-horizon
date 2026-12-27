import { LiveCalibrationPanel } from "./LiveCalibrationPanel";
import { useMemo, useState, type ReactNode } from "react";
import { captureDelayMs, checkpointCorrect, hasRecordedPosition, publicPaperSkipLabel, recordedPaperPnl, recordPUp, trackRecordCsv, type PublicRecord } from "@/lib/desk/public-research";
import { WindowAuditCard } from "./WindowAuditCard";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { cn } from "@/lib/utils";
import { PAPER_ENTRY_MINUTE } from "@/lib/desk/paper-schedule";
import { MARKS } from "@/lib/desk/forecast";

export type RecordRow = PublicRecord;

function isAutomaticPaper(row: RecordRow) {
  return row.kind === "paper" && row.minute === PAPER_ENTRY_MINUTE;
}
function isCheckpoint(row: RecordRow) {
  return row.kind === "prediction" && MARKS.includes(row.minute as (typeof MARKS)[number]);
}

export function rowDecision(row: RecordRow): string {
  if (row.missed) return "Missed check";
  if (hasRecordedPosition(row)) {
    const pnl = recordedPaperPnl(row);
    if (pnl !== null) return pnl > 0 ? "Won after costs" : pnl < 0 ? "Lost after costs" : "Break-even";
    return row.official_result === "PENDING" ? "Simulated trade waiting for score"
      : row.official_result === "YES" || row.official_result === "NO"
        ? "Official result recorded; simulated score unavailable" : "Not scored: no final YES/NO outcome";
  }
  return isAutomaticPaper(row) ? "Checked; no entry" : row.direction ? "Forecast recorded" : "No forecast";
}

export function summarize(rows: RecordRow[], asOf = Date.now()) {
  // The accuracy denominator is unique, resolved prediction checkpoints—not paper rows,
  // missed captures, pending settlements, or duplicate records for the same mark.
  const settled = rows.filter(r => checkpointCorrect(r) !== null);
  const windowKey = (row: RecordRow) => `${row.ticker}:${row.window_start}`;
  const checkpoints = new Map<string, RecordRow>();
  for (const row of settled) {
    const key = `${windowKey(row)}:${row.minute}`;
    const previous = checkpoints.get(key);
    if (!previous || Date.parse(row.captured_at) > Date.parse(previous.captured_at)) checkpoints.set(key, row);
  }
  const scored = [...checkpoints.values()];
  // Coverage is based on the same canonical mark identity as accuracy. Missing
  // slots in recorded, closed windows are NOT evidence of a missed capture.
  const canonical = rows.filter(r => r.kind === "prediction" && MARKS.includes(r.minute as (typeof MARKS)[number]));
  const recorded = new Map<string, RecordRow>();
  for (const r of canonical) {
    const key = `${windowKey(r)}:${r.minute}`;
    const previous = recorded.get(key);
    if (!previous || Date.parse(r.captured_at) > Date.parse(previous.captured_at)) recorded.set(key, r);
  }
  const recordedWindows = new Map<string, { end: number; marks: number }>();
  let missed = 0;
  for (const [key,r] of recorded) {
    if (!checkpoints.has(key) && r.missed) missed++;
    const w = windowKey(r);
    const prior = recordedWindows.get(w);
    const end = Date.parse(r.window_end);
    recordedWindows.set(w, { end: prior ? Math.max(prior.end,end) : end, marks: (prior?.marks ?? 0)+1 });
  }
  const closed = [...recordedWindows.values()].filter(w => Number.isFinite(w.end) && w.end <= asOf);
  const coverage = {
    recorded: recorded.size,
    recordedWindows: recordedWindows.size,
    missed,
    otherUnscored: recorded.size - scored.length - missed,
    closedWindows: closed.length,
    completeClosedWindows: closed.filter(w => w.marks === MARKS.length).length,
    absentClosedSlots: closed.reduce((n,w) => n + MARKS.length - w.marks,0),
    duplicateRows: canonical.length - recorded.size,
  };
  const right = scored.filter((r) => r.direction === r.official_direction).length;
  const byVersion = new Map<string, {version:string; scored:number; correct:number}>();
  for (const row of scored) {
    const version = row.model_version.trim() || "none";
    const count = byVersion.get(version) ?? {version,scored:0,correct:0};
    count.scored++;
    if (row.direction === row.official_direction) count.correct++;
    byVersion.set(version,count);
  }
  const scoredByVersion = [...byVersion.values()].sort((a,b) => b.scored - a.scored || a.version.localeCompare(b.version));
  const baselineOnly = scoredByVersion.length === 1 && scoredByVersion[0]?.version === "baseline-gauss";
  const windows = new Set(scored.map(windowKey)).size;
  // A paper trade exists only when the checkpoint actually recorded an ENTER
  // signal and a complete position (side, entry price and fees). The settlement
  // writer only computes net_pnl for that complete position; mirror that contract
  // here so legacy or malformed rows cannot inflate the trade denominator.
  const completeEntries = rows.filter(r => (isCheckpoint(r) || isAutomaticPaper(r)) && hasRecordedPosition(r));
  const entryKey = (r: RecordRow) => `${windowKey(r)}:${r.minute}`;
  const resolvedEntries = new Set(completeEntries.filter(r => r.official_result !== "PENDING").map(entryKey));
  const pendingPaper = new Set(completeEntries.filter(r => r.official_result === "PENDING" && !resolvedEntries.has(entryKey(r))).map(entryKey)).size;
  const paperChecks = new Map<string, RecordRow>();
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
  const latestTrades = new Map<string, RecordRow>();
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
    coverage,
    scoredByVersion,
    baselineOnly,
    scored: scored.length,
    right,
    checkpointAccuracy: scored.length ? right / scored.length : null,
    windows,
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

/** Do not render an empty or cached summary as a successful history response. */
export function TrackRecordAvailability({ status, retrying, onRetry, children }: {
  status: "pending" | "error" | "success";
  retrying: boolean;
  onRetry: () => void;
  children: ReactNode;
}) {
  if (status === "success") return <>{children}</>;
  return (
    <section className="desk-card">
      <div className="desk-label">Track record &amp; prediction log</div>
      {status === "pending" ? (
        <div className="mt-2" role="status">
          <p className="text-sm text-muted-foreground">Loading prediction history…</p>
          <div className="instrument-results-skeleton" aria-hidden="true"><i /><i /><i /></div>
        </div>
      ) : (
        <>
          <p role="alert" className="mt-2 text-sm text-wa">Prediction history unavailable. No statistics or CSV can be verified until the history loads successfully.</p>
          <button type="button" disabled={retrying} onClick={onRetry} className="mt-2 rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-50">
            {retrying ? "Retrying…" : "Retry history"}
          </button>
        </>
      )}
    </section>
  );
}

export function TrackRecord({ rows, asset, onClear, onRestore, clearedAt }: {
  rows: RecordRow[];
  asset: string | null;
  onRestore?: () => void;
  onClear: () => void;
  clearedAt: number | null;
}) {
  // Include automatic practice decisions separately from canonical accuracy marks.
  const view = useMemo(() => rows.filter((r) =>
    (isCheckpoint(r) || isAutomaticPaper(r)) &&
    (asset === null || r.asset === asset) &&
    (!clearedAt || Date.parse(r.captured_at) >= clearedAt),
  ), [rows, asset, clearedAt]);
  const [visibleLimit, setVisibleLimit] = useState(200);
  const visibleRows = view.slice(0, visibleLimit);
  const s = summarize(view);
  const latestPaper = view.filter(row => isAutomaticPaper(row) && Number.isFinite(Date.parse(row.captured_at))).reduce<RecordRow | null>((latest, row) =>
    !latest || Date.parse(row.captured_at) > Date.parse(latest.captured_at) ? row : latest, null);
  const latestPaperTime = latestPaper && Number.isFinite(Date.parse(latestPaper.captured_at))
    ? fmtCentralTimestamp(Date.parse(latestPaper.captured_at)) : null;

  const exportCsv = () => {
    const blob = new Blob([trackRecordCsv(view)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `horizon-forecasts-${asset ?? "all"}-${new Date().toISOString().slice(0, 16)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-3"><WindowAuditCard rows={view} /></div>
      <div className="desk-card">
        <h3 className="text-lg font-semibold">Horizon’s forecast record</h3>
        <p className="mt-1 text-sm font-medium">{asset ?? "All assets"}</p>
        <p className="mt-1 text-sm text-muted-foreground">Scored against official Kalshi outcomes. This includes baseline forecasts, but not market-favorite simulations or your own practice trades.</p>
        <div className="mt-3 space-y-3">
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <h4 className="font-semibold">Scored forecasts</h4>
            {s.scored === 0 ? <p className="mt-1 text-sm">No scored predictions in this view yet.</p> :
              <p className="desk-num mt-1 text-lg">{s.right} correct out of {s.scored} scored checks</p>}
            {s.baselineOnly && <p className="mt-1 text-sm">All scored forecasts in this view came from the simple baseline, not a validated production model.</p>}
            {s.scoredByVersion.length > 0 && !s.baselineOnly && <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-2">Show scored checks by forecast version</summary>
              <ul className="space-y-1 text-xs">{s.scoredByVersion.map(row => <li key={row.version} className="break-all">
                {row.version === "baseline-gauss" ? "Simple baseline" : row.version === "none" ? "Version unavailable" : row.version}: {row.correct} correct out of {row.scored}
              </li>)}</ul>
            </details>}
            <p className="mt-1 text-sm">{s.coverage.recorded} recorded · {s.coverage.missed} marked missed · {s.coverage.otherUnscored} other unscored.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {s.windows > 0 && <>Scored results cover {s.windows} market {s.windows === 1 ? "window" : "windows"}. </>}
              This count alone doesn’t establish reliability or a trading win rate.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <h4 className="font-semibold">Horizon model paper results</h4>
            <p className="mt-1 text-sm">{latestPaperTime ? `Latest recorded check: ${latestPaperTime}` : "No paper check recorded in this view."}</p>
            {s.paperChecks > 0 && <p className="mt-1 text-sm">{s.paperChecks} automatic checks · {s.paperSkipped} without entry · {s.paperMissed} missed.</p>}
            {s.paperSkipReasons.length > 0 && <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-2 text-sm">Why Horizon skipped entries</summary>
              <p className="text-xs text-muted-foreground">One recorded reason per check in this view. Missed checks, losses and the market-favorite benchmark are separate.</p>
              <dl className="mt-2 space-y-1 text-sm">{s.paperSkipReasons.map(({reason,count}) =>
                <div key={reason} className="flex justify-between gap-2"><dt>{reason}</dt><dd className="desk-num">{count}</dd></div>
              )}</dl>
            </details>}
            <p className="mt-1 text-sm">{s.pendingPaper} waiting for an official result. No Kalshi orders are sent.</p>
            {s.trades === 0 ? <p className="mt-1 text-sm">No qualifying paper trades have been scored in this view. Win rate and profit or loss are unavailable.</p>
              : <dl className="desk-num mt-2 space-y-2 text-sm">
                <div className="flex justify-between gap-2"><dt>Settled paper trades</dt><dd>{s.trades}</dd></div>
                <div className="flex justify-between gap-2"><dt>Wins / losses / break-even</dt><dd>{s.tradeWins} / {s.tradeLosses} / {s.tradeBreakEven}</dd></div>
                <div className="flex justify-between gap-2"><dt>Win rate</dt><dd>{((s.tradeWinRate ?? 0) * 100).toFixed(1)}%</dd></div>
                <div className="flex justify-between gap-2"><dt>Simulated profit or loss</dt>
                  <dd className={s.paper > 0 ? "text-up" : s.paper < 0 ? "text-dn" : ""}>{s.paper > 0 ? "+" : s.paper < 0 ? "−" : ""}${Math.abs(s.paper).toFixed(2)}</dd>
                </div>
              </dl>}
          </div>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer py-2 text-sm font-medium">Coverage and how results are counted</summary>
          <dl className="desk-num mt-2 space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Windows evaluated</dt><dd>{s.windows}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Recorded checkpoints</dt><dd>{s.coverage.recorded}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Recorded missed checkpoints</dt><dd>{s.coverage.missed}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Other unscored checkpoints</dt><dd>{s.coverage.otherUnscored}</dd></div>
            {!clearedAt && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Complete closed windows</dt><dd>{s.coverage.completeClosedWindows}/{s.coverage.closedWindows}</dd></div>}
            {!clearedAt && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Absent slots in recorded closed windows</dt><dd>{s.coverage.absentClosedSlots}</dd></div>}
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Prediction accuracy counts unique, settled checkpoints with a correct direction. It is not a trading win rate. Paper results count only complete, officially settled positions, one contract at the asking price plus recorded fees and any slippage allowance. Missing rows are not recorded misses, and windows with no records aren’t counted here.</p>
        </details>
        <a className="mt-3 inline-flex min-h-11 items-center text-sm underline" href="/desk/paper-trading-ev">Open your practice log</a>
      </div>
      <div className="desk-card overflow-hidden p-0 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <div>
            <div className="desk-label">Prediction log</div>
            <p className="mt-1 text-[10px] text-muted-foreground">
              Showing {visibleRows.length} of {view.length} records in this view. {clearedAt ? "Earlier forecasts are hidden on this device. " : ""} The summary and CSV include the full loaded view.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCsv} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary">Export CSV</button>
            {clearedAt && onRestore ? <button type="button" onClick={onRestore} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary">Show earlier forecasts</button>
              : <button type="button" onClick={onClear} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary" title="Only hides dates in this browser. Nothing is deleted.">Hide earlier forecasts</button>}
          </div>
        </div>
        <div className="mt-2 max-h-96 overflow-auto">
          <table role="table" className="desk-responsive-table desk-table w-full">
            <thead role="rowgroup" className="sticky top-0 bg-card">
              <tr role="row"><th role="columnheader">Window</th><th role="columnheader">Checkpoint</th><th role="columnheader">Asset</th><th role="columnheader">Direction bias</th><th role="columnheader">Horizon’s decision</th><th role="columnheader">P(up)</th><th role="columnheader">Kalshi outcome</th><th role="columnheader">Right?</th><th role="columnheader">Paper ¢</th></tr>
            </thead>
            <tbody role="rowgroup">
              {view.length === 0 && (
                <tr role="row"><td role="cell" colSpan={9} className="py-6 text-center text-muted-foreground">No checkpoints captured yet. A scheduled check is not evidence that a prediction was recorded.</td></tr>
              )}
              {visibleRows.map((r) => {
                const p = recordPUp(r);
                const right = checkpointCorrect(r);
                const pnl = recordedPaperPnl(r);
                const delay = captureDelayMs(r);
                return (
                  <tr role="row" key={r.id} className={cn(r.missed && "opacity-50")}>
                    <td role="cell" title={r.ticker}><span aria-hidden="true" className="desk-responsive-label">Window</span><div className="desk-responsive-value">{fmtCentralTimestamp(Date.parse(r.window_end))}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Checkpoint</span><div className="desk-responsive-value">
                      <details>
                        <summary className="cursor-pointer whitespace-nowrap">
                          {r.minute} min{isAutomaticPaper(r) ? " · Paper check" : ""}{r.missed && <span className="ml-1 text-wa">missed</span>}
                        </summary>
                        <dl className="mt-1 whitespace-nowrap text-[11px] text-muted-foreground">
                          <dt>Scheduled</dt><dd>{r.scheduled_at}</dd>
                          <dt>{r.missed ? "Miss recorded" : "Checkpoint recorded"}</dt><dd>{r.captured_at}</dd>
                          <dt>Capture delay</dt><dd>{delay == null ? "—" : `${delay} ms`}</dd>
                          <dt>Window close</dt><dd>{r.window_end}</dd>
                          <dt>Settlement recorded</dt><dd>{r.settled_at ?? "—"}</dd>
                        </dl>
                      </details>
                    </div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Asset</span><div className="desk-responsive-value">{r.asset}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Direction bias</span><div className="desk-responsive-value">{r.direction ? <span className={r.direction === "UP" ? "text-up" : "text-dn"}>{r.direction}</span> : "—"}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Decision</span><div className="desk-responsive-value"><span className={r.signal.startsWith("ENTER") ? "text-up" : r.signal === "NO EDGE" ? "text-wa" : "text-muted-foreground"}>{rowDecision(r)}</span>
                      {!r.missed && (!r.side || !r.signal.startsWith("ENTER")) && r.skip_reason && <p className="text-xs text-muted-foreground">{publicPaperSkipLabel(r.skip_reason)}</p>}
                      {hasRecordedPosition(r) && <p className="text-xs text-muted-foreground">Simulated {r.side}</p>}
                    </div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">P(up)</span><div className="desk-responsive-value">{p == null ? "—" : `${(p * 100).toFixed(1)}%`}</div></td>
                    <td role="cell" className={r.official_result === "YES" ? "text-up" : r.official_result === "NO" ? "text-dn" : "text-muted-foreground"}><span aria-hidden="true" className="desk-responsive-label">Kalshi outcome</span><div className="desk-responsive-value">{r.official_result === "PENDING" ? "Not finalized" : r.official_result}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Right?</span><div className="desk-responsive-value">{right == null ? "—" : right ? <span className="text-up">✓</span> : <span className="text-dn">✗</span>}</div></td>
                    <td role="cell" className={pnl == null ? "text-muted-foreground" : pnl >= 0 ? "text-up" : "text-dn"}><span aria-hidden="true" className="desk-responsive-label">Paper ¢</span><div className="desk-responsive-value">{pnl == null ? "—" : `${pnl >= 0 ? "+" : ""}${(pnl * 100).toFixed(1)}`}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visibleRows.length < view.length && <button type="button" onClick={() => setVisibleLimit(n => n + 200)} className="m-3 min-h-11 rounded-md border border-border px-3 text-sm hover:bg-secondary">
          Show {Math.min(200, view.length - visibleRows.length)} older records
        </button>}
      </div>
      <div className="lg:col-span-3">
        {asset ? <LiveCalibrationPanel rows={view} asset={asset} /> : <p className="desk-card text-sm text-muted-foreground">Choose an individual crypto asset above to inspect its probability calibration and matched market scores. Different assets and model versions are not pooled.</p>}
      </div>
    </section>
  );
}
