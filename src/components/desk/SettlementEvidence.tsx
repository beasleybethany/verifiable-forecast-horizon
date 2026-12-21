import { useState } from "react";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import type { PublicAudit } from "@/lib/desk/public-research";

export function SettlementEvidence({ status, rows }: { status: "pending" | "error" | "success"; rows: PublicAudit[] }) {
  const [filter, setFilter] = useState("");
  const visible = rows.filter(row => row.ticker.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="desk-card">
    <h3 className="desk-label">Recent public settlement evidence</h3>
    {status !== "success" ? <p role={status === "error" ? "alert" : "status"} className="mt-2 text-sm">{status === "error" ? "Settlement evidence unavailable." : "Loading settlement evidence…"}</p> :
      rows.length === 0 ? <p className="mt-2 text-sm">No public settlement evidence returned.</p> : <>
        <label className="mt-2 block text-sm" htmlFor="settlement-ticker">Filter by contract ticker</label>
        <input id="settlement-ticker" type="search" value={filter} onChange={event => setFilter(event.target.value)}
          placeholder="Example: KXBTC15M" className="mb-2 min-h-11 max-w-full rounded border bg-background px-3 text-base" />
        {visible.length === 0 ? <p role="status" className="text-sm">No matching ticker in the recent records.</p> :
          <div className="overflow-x-auto"><table className="desk-table w-full">
            <thead><tr><th scope="col">Contract</th><th scope="col">Received (Central)</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>
            <tbody>{visible.map(row => <tr key={row.id}>
              <td>{row.ticker}</td><td><time dateTime={row.received_at}>{fmtCentralTimestamp(Date.parse(row.received_at))}</time></td><td>{row.result ?? "—"}</td>
              <td>{row.source_url && <a className="underline" href={row.source_url} rel="noreferrer" target="_blank">Official source</a>}
                <details><summary className="min-h-11 cursor-pointer py-2 underline">Details</summary>
                  <p className="whitespace-normal break-all">Rules fingerprint: {row.rules_sha256 ?? "Unavailable"}</p>
                  <p>Original timestamp: {row.received_at}</p>
                </details>
              </td>
            </tr>)}</tbody>
          </table></div>}
      </>}
    <p className="mt-3 text-xs text-muted-foreground">Search covers the latest public records loaded here, not the full archive. Private data stays restricted.</p>
  </section>;
}
