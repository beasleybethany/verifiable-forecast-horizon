import { useState } from "react";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { auditReceiptDelayMs, type PublicAudit } from "@/lib/desk/public-research";

export function SettlementEvidence({ status, rows, retrying, onRetry, tickerFilter, onTickerFilter }: { status: "pending" | "error" | "success"; rows: PublicAudit[]; retrying?: boolean; onRetry?: () => void; tickerFilter?: string; onTickerFilter?: (ticker: string) => void }) {
  const [localFilter, setLocalFilter] = useState("");
  const filter = tickerFilter ?? localFilter;
  const setFilter = onTickerFilter ?? setLocalFilter;
  const visible = rows.filter(row => row.ticker.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="desk-card">
    <h3 className="desk-label">Recent public settlement evidence</h3>
    <p className="mt-1 text-xs text-muted-foreground">The archive covers recent public records across assets, independent of the selected asset above. Use the ticker filter to narrow the loaded records.</p>
    {status !== "success" ? <p role={status === "error" ? "alert" : "status"} className="mt-2 text-sm">{status === "error" ? "Settlement evidence unavailable." : "Loading settlement evidence…"}</p> :
      rows.length === 0 ? <p className="mt-2 text-sm">No public settlement evidence returned.</p> : <>
        <p className="mt-2 text-sm">Showing {visible.length} of {rows.length} latest loaded records (up to 40).</p>
        <label className="mt-2 block text-sm" htmlFor="settlement-ticker">Filter by contract ticker</label>
        <input id="settlement-ticker" type="search" maxLength={90} value={filter} onChange={event => setFilter(event.target.value)}
          placeholder="Example: KXBTC15M" className="mb-2 min-h-11 max-w-full rounded border bg-background px-3 text-base" />
        {visible.length === 0 ? <p role="status" className="text-sm">No matching ticker in the recent records.</p> :
          <div className="overflow-x-auto"><table role="table" className="desk-responsive-table desk-table w-full">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Contract</th><th role="columnheader" scope="col">Received (Central)</th><th role="columnheader" scope="col">Result</th><th role="columnheader" scope="col">Evidence</th></tr></thead>
            <tbody role="rowgroup">{visible.map(row => { const delay = auditReceiptDelayMs(row); const delayed = delay !== null && delay > 120_000;
              return <tr role="row" key={row.id}>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Contract</span><div className="desk-responsive-value">{row.ticker}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Received (Central)</span><div className="desk-responsive-value"><time dateTime={row.received_at}>{fmtCentralTimestamp(Date.parse(row.received_at))}</time>{delayed && <span className="ml-1 inline-block rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-xs">Delayed (+{Math.floor(delay / 60_000)}m {Math.floor(delay / 1000) % 60}s)</span>}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Result</span><div className="desk-responsive-value">{row.result === "YES" || row.result === "NO" ? <span className={"inline-block rounded border px-2 py-0.5 text-xs " + (row.result === "YES" ? "border-emerald-500/30 bg-emerald-500/10" : "border-rose-500/30 bg-rose-500/10")}>{row.result}</span> : row.result ?? "—"}</div></td>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Evidence</span><div className="desk-responsive-value">{row.source_url && <a className="underline" href={row.source_url} rel="noreferrer" target="_blank">Official source</a>}
                <details><summary className="min-h-11 cursor-pointer py-1 underline">Details</summary>
                  <p className="whitespace-normal break-all">Rules fingerprint: {row.rules_sha256 ?? "Unavailable"}</p>
                  <p>Original timestamp: {row.received_at}</p>
                  {row.close_at && <p>Verified scheduled close: <time dateTime={row.close_at}>{fmtCentralTimestamp(Date.parse(row.close_at))}</time></p>}
                  {delayed && <p>Receipt was delayed. The recorded settlement evidence does not establish the cause or the exact exchange finalization time.</p>}
                  {!row.close_at && <p>Scheduled close not verified in this evidence; receipt delay unavailable.</p>}
                </details>
              </div></td>
            </tr>; })}</tbody>
          </table></div>}
      </>}
    {status === "error" && onRetry && <button type="button" className="min-h-11 underline" disabled={retrying} onClick={onRetry}>{retrying ? "Retrying…" : "Retry evidence"}</button>}
    <p className="mt-3 text-xs text-muted-foreground">Search covers the latest public records loaded here, not the full archive. Private data stays restricted.</p>
  </section>;
}
