import { SITE_COPY } from "@/lib/desk/site-copy";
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
      <div className="desk-label">Past results &amp; prediction history</div>
      {status === "pending" ? (
        <div className="mt-2" role="status">
          <p className="text-sm text-muted-foreground">Loading past predictions…</p>
          <div className="instrument-results-skeleton" aria-hidden="true"><i /><i /><i /></div>
        </div>
      ) : (
        <>
          <p role="alert" className="mt-2 text-sm text-wa">Past predictions are unavailable. Results and the download cannot be verified until the history loads.</p>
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
  const latestPaper = view.filter(isAutomaticPaper).reduce<RecordRow | null>((latest, row) =>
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
        <h3 className="text-lg font-semibold">{SITE_COPY.results.guessRecord}</h3>
        <p className="mt-1 text-sm font-medium">{asset ?? "All assets"}</p>
        <p className="mt-1 text-sm text-muted-foreground">We compare the predicted price direction with the official Kalshi result for each 15-minute market. This includes simple baseline forecasts, but not the market-favorite test or your own practice trades.</p>
        <div className="mt-3 space-y-3">
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <h4 className="font-semibold">Guesses checked against the official result</h4>
            {s.scored === 0 ? <p className="mt-1 text-sm">No predictions have been checked against a final result in this view yet.</p> :
              <p className="mt-1 text-lg"><span className="desk-num">{s.right}</span> right out of <span className="desk-num">{s.scored}</span> guesses</p>}
            {s.baselineOnly && <p className="mt-1 text-sm">All checked predictions here use a simple starting model. It has not been proven reliable.</p>}
            {s.scoredByVersion.length > 0 && !s.baselineOnly && <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-2">See results by prediction model</summary>
              <ul className="space-y-1 text-xs">{s.scoredByVersion.map(row => <li key={row.version} className="break-all">
                {row.version === "baseline-gauss" ? "Simple baseline" : row.version === "none" ? "Version unavailable" : row.version}: {row.correct} correct out of {row.scored}
              </li>)}</ul>
            </details>}
            <p className="mt-1 text-sm">{s.coverage.recorded} recorded · {s.coverage.missed} marked missed · {s.coverage.otherUnscored} not scored for other reasons.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {s.windows > 0 && <>Checked results cover {s.windows} 15-minute market {s.windows === 1 ? "window" : "windows"}. </>}
              Getting the direction right doesn’t establish reliability or mean a practice trade earned money. Only guesses with a verified official result count here.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <h4 className="font-semibold">App’s Practice Trades</h4>
            <p className="mt-1 text-sm">{latestPaperTime ? `Latest recorded check: ${latestPaperTime}` : "No automatic practice check recorded in this view."}</p>
            {s.paperChecks > 0 && <p className="mt-1 text-sm">{s.paperChecks} automatic checks · {s.paperSkipped} checked without a practice trade · {s.paperMissed} marked missed.</p>}
            {s.paperSkipReasons.length > 0 && <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-2 text-sm">Why the app skipped practice trades</summary>
              <p className="text-xs text-muted-foreground">One saved reason per check. A skipped check is not a losing trade or a missed check. The market-favorite test is separate.</p>
              <dl className="mt-2 space-y-1 text-sm">{s.paperSkipReasons.map(({reason,count}) =>
                <div key={reason} className="flex justify-between gap-2"><dt>{reason}</dt><dd className="desk-num">{count}</dd></div>
              )}</dl>
            </details>}
            <p className="mt-1 text-sm">{s.pendingPaper} practice trades waiting for an official result. No real or demo Kalshi orders are sent.</p>
            {s.trades === 0 ? <p className="mt-1 text-sm">No completed practice trades have a verified money result in this view. Win rate and profit or loss are not available.</p>
              : <dl className="desk-num mt-2 space-y-2 text-sm">
                <div className="flex justify-between gap-2"><dt>Completed practice trades</dt><dd>{s.trades}</dd></div>
                <div className="flex justify-between gap-2"><dt>Gains / losses / no gain or loss</dt><dd>{s.tradeWins} / {s.tradeLosses} / {s.tradeBreakEven}</dd></div>
                <div className="flex justify-between gap-2"><dt>Win rate</dt><dd>{((s.tradeWinRate ?? 0) * 100).toFixed(1)}%</dd></div>
                <div className="flex justify-between gap-2"><dt>Practice money gained or lost after costs</dt>
                  <dd className={s.paper > 0 ? "text-up" : s.paper < 0 ? "text-dn" : ""}>{s.paper > 0 ? "+" : s.paper < 0 ? "−" : ""}${Math.abs(s.paper).toFixed(2)}</dd>
                </div>
              </dl>}
          </div>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer py-2 text-sm font-medium">Tracking summary: what was checked and what is missing</summary>
          <dl className="desk-num mt-2 space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">15-minute windows with checked predictions</dt><dd>{s.windows}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Scheduled checks with a saved record</dt><dd>{s.coverage.recorded}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Checks recorded as missed</dt><dd>{s.coverage.missed}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Other checks without a final score</dt><dd>{s.coverage.otherUnscored}</dd></div>
            {!clearedAt && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Closed windows with all expected checks saved</dt><dd>{s.coverage.completeClosedWindows}/{s.coverage.closedWindows}</dd></div>}
            {!clearedAt && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Missing records in closed windows with other saved checks</dt><dd>{s.coverage.absentClosedSlots}</dd></div>}
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Each saved checkpoint is counted once when the official result confirms whether its predicted direction was right. This is not a trading win rate. Each guess refers to the price direction, while the actual winner is the official YES or NO contract result. Practice results count only completed trades with an official result and recorded costs: one contract at the quoted buying price, fees, and any recorded price-movement allowance. A missing record is not proof a check was missed. Windows with no records are not counted here.</p>
        </details>
        <a className="mt-3 inline-flex min-h-11 items-center text-sm underline" href="/desk/paper-trading-ev">Open your practice log</a>
      </div>
      <div className="desk-card overflow-hidden p-0 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <div>
            <div className="desk-label">{SITE_COPY.results.pastGuesses}</div>
            <p className="mt-1 text-[10px] text-muted-foreground">
              Showing {visibleRows.length} of {view.length} records in this view. Includes scheduled checks with no guess and practice checks. {clearedAt ? "Older guesses are hidden on this device. " : ""} The summary and CSV include the full loaded view.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCsv} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary">{SITE_COPY.results.download}</button>
            {clearedAt && onRestore ? <button type="button" onClick={onRestore} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary">Show older guesses</button>
              : <button type="button" onClick={onClear} className="min-h-11 rounded-md border border-border px-2 text-xs hover:bg-secondary" title="Only hides dates in this browser. Nothing is deleted.">Hide older guesses</button>}
          </div>
        </div>
        <div className="mt-2 max-h-96 overflow-auto">
          <table role="table" className="desk-responsive-table desk-table w-full">
            <thead role="rowgroup" className="sticky top-0 bg-card">
              <tr role="row"><th role="columnheader">{SITE_COPY.results.table.window}</th><th role="columnheader">{SITE_COPY.results.table.checkpoint}</th><th role="columnheader">{SITE_COPY.results.table.asset}</th><th role="columnheader">{SITE_COPY.results.table.pick}</th><th role="columnheader">{SITE_COPY.results.table.decision}</th><th role="columnheader">{SITE_COPY.results.table.chanceUp}</th><th role="columnheader">{SITE_COPY.results.table.outcome}</th><th role="columnheader">{SITE_COPY.results.table.right}</th><th role="columnheader">{SITE_COPY.results.table.profit}</th></tr>
            </thead>
            <tbody role="rowgroup">
              {view.length === 0 && (
                <tr role="row"><td role="cell" colSpan={9} className="py-6 text-center text-muted-foreground">No checks have been saved yet. A scheduled check does not prove a prediction was recorded.</td></tr>
              )}
              {visibleRows.map((r) => {
                const p = recordPUp(r);
                const right = checkpointCorrect(r);
                const pnl = recordedPaperPnl(r);
                const delay = captureDelayMs(r);
                return (
                  <tr role="row" key={r.id} className={cn(r.missed && "opacity-50")}>
                    <td role="cell" title={r.ticker}><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.window}</span><div className="desk-responsive-value">{fmtCentralTimestamp(Date.parse(r.window_end))}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.checkpoint}</span><div className="desk-responsive-value">
                      <details>
                        <summary className="cursor-pointer whitespace-nowrap">
                          Minute {r.minute}{isAutomaticPaper(r) ? " · Practice check" : ""}{r.missed && <span className="ml-1 text-wa">missed</span>}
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
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.asset}</span><div className="desk-responsive-value">{r.asset}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.pick}</span><div className="desk-responsive-value">{r.direction ? <span className={r.direction === "UP" ? "text-up" : "text-dn"}>{r.direction}</span> : "—"}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.decision}</span><div className="desk-responsive-value"><span className={r.signal.startsWith("ENTER") ? "text-up" : r.signal === "NO EDGE" ? "text-wa" : "text-muted-foreground"}>{rowDecision(r)}</span>
                      {!r.missed && (!r.side || !r.signal.startsWith("ENTER")) && r.skip_reason && <p className="text-xs text-muted-foreground">{publicPaperSkipLabel(r.skip_reason)}</p>}
                      {hasRecordedPosition(r) && <p className="text-xs text-muted-foreground">Simulated {r.side}</p>}
                    </div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.chanceUp}</span><div className="desk-responsive-value">{p == null ? "—" : `${(p * 100).toFixed(1)}%`}</div></td>
                    <td role="cell" className={r.official_result === "YES" ? "text-up" : r.official_result === "NO" ? "text-dn" : "text-muted-foreground"}><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.outcome}</span><div className="desk-responsive-value">{r.official_result === "PENDING" ? "Not finalized" : r.official_result}</div></td>
                    <td role="cell"><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.right}</span><div className="desk-responsive-value">{right == null ? "—" : right ? <span className="text-up" aria-label="Correct direction">✓</span> : <span className="text-dn" aria-label="Incorrect direction">✗</span>}</div></td>
                    <td role="cell" className={pnl == null ? "text-muted-foreground" : pnl >= 0 ? "text-up" : "text-dn"}><span aria-hidden="true" className="desk-responsive-label">{SITE_COPY.results.table.profit}</span><div className="desk-responsive-value">{pnl == null ? "—" : `${pnl >= 0 ? "+" : ""}${(pnl * 100).toFixed(1)}`}</div></td>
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
        {asset ? <LiveCalibrationPanel rows={view} asset={asset} /> : <p className="desk-card text-sm text-muted-foreground">Choose one cryptocurrency above to see whether its predicted chances match what actually happened, and compare it with Kalshi on the same recorded markets. Results for different assets and model versions are kept separate.</p>}
      </div>
    </section>
  );
}
