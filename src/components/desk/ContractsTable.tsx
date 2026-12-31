import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { hasFreshMarketQuote, type ForecastResult, type LiveInput } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { fmtCents, fmtCentralTimestamp, fmtClock, fmtPct, windowPhase } from "@/lib/desk/format";
import { projectPaperDecision } from "./PaperDecisionSummary";
import { currentContract } from "./CurrentDecision";
import { missingEdgeHint } from "@/lib/desk/live-display-diagnostics";
import type { SpotView } from "@/hooks/useSpotFeeds";
import { cn } from "@/lib/utils";

export function ContractsTable({ markets, forecasts, quotesUsable, now, onSelect, selected, spots, liveInputs, emptyMessage = "No verified active contracts returned." }: {
  markets: readonly MarketView[];
  forecasts: Partial<Record<AssetId, ForecastResult>>;
  quotesUsable: boolean;
  now: number;
  onSelect: (a: AssetId) => void;
  selected: AssetId;
  spots?: Partial<Record<AssetId, SpotView>>;
  liveInputs?: Partial<Record<AssetId, LiveInput>>;
  emptyMessage?: string;
}) {
  const isCurrent = (m: MarketView | undefined) =>
    quotesUsable && m != null && hasFreshMarketQuote(m.fetchedAt, now) && currentContract(m, now, "Fresh");
  const canDisplay = (id: AssetId) => ASSETS.some(a => a.id === id && a.kind === "crypto") &&
    isCurrent(markets.find(m => m.asset === id));
  // Sort descending by validated net edge; nulls stay at the bottom without NaN comparisons.
  const sortedAssets = [...ASSETS].sort((a, b) => {
    const fA = forecasts[a.id];
    const fB = forecasts[b.id];
    const edgeA = canDisplay(a.id) && fA?.modelValidated ? fA.netEdge : null;
    const edgeB = canDisplay(b.id) && fB?.modelValidated ? fB.netEdge : null;

    if (edgeA == null && edgeB == null) return 0;
    if (edgeA == null) return 1;
    if (edgeB == null) return -1;
    return edgeB - edgeA;
  });

  return (
    <section className="desk-card instrument-contracts overflow-hidden p-0">
      <div className="flex items-center justify-between px-4 pt-3">
        <h3 className="decision-chart-heading">Contract windows</h3>
        <span className="text-[11px] text-muted-foreground">Kalshi quote snapshots</span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table role="table" className="desk-responsive-table desk-table w-full">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">Contract ticker</th>
              <th role="columnheader">Window left</th>
              <th role="columnheader">YES ask</th>
              <th role="columnheader">NO ask</th>
              <th role="columnheader">Est. Net edge (after costs)</th>
              <th role="columnheader">Quote observed</th>
              <th role="columnheader">Rules</th>
              <th role="columnheader">Status</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {markets.length === 0 && (
              <tr role="row"><td role="cell" colSpan={8} className="py-6 text-center text-muted-foreground">{emptyMessage}</td></tr>
            )}
            {sortedAssets.map((a) => {
              const m = markets.find((x) => x.asset === a.id);
              if (!m) return null;
              const fresh = isCurrent(m);
              const f = forecasts[a.id];
              const entry = f && f.pYes != null && Number.isFinite(f.pYes) && f.pYes >= 0 && f.pYes <= 1
                ? projectPaperDecision({forecast:f, market:m, now, live:canDisplay(a.id) && f.quality !== "LOW"}).entry : null;
              const isVal = canDisplay(a.id) && !!f?.modelValidated;
              const edge = isVal ? f?.netEdge ?? null : null;
              const side = f?.side ?? "";

              return (
                <tr
                  key={m.ticker}
                  className={cn(
                    "hover:bg-secondary",
                    selected === a.id && "bg-secondary",
                    entry && "bg-up/10 font-medium"
                  )}
                >
                  <td role="cell" title={m.title}><span aria-hidden="true" className="desk-responsive-label">Contract ticker</span><div className="desk-responsive-value">
                    {entry && <span className="text-up font-bold">● </span>}
                    <button type="button" aria-pressed={selected === a.id} className="min-h-11 break-all text-left underline underline-offset-2" onClick={() => onSelect(a.id)}>{m.ticker}</button>
                    {a.kind === "commodity" && <span className="block text-xs text-muted-foreground">Market data only</span>}
                  </div></td>
                  <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Window left</span><div className="desk-responsive-value">{fmtClock(m.windowEnd - now)}</div></td>
                  <td role="cell" className="text-up"><span aria-hidden="true" className="desk-responsive-label">YES ask</span><div className="desk-responsive-value">{fmtCents(m.yesAsk)}</div></td>
                  <td role="cell" className="text-dn"><span aria-hidden="true" className="desk-responsive-label">NO ask</span><div className="desk-responsive-value">{fmtCents(m.noAsk)}</div></td>
                  <td role="cell" className={cn(
                    edge == null ? "text-muted-foreground" : edge >= 0.065 ? "text-up font-semibold" : edge < 0 ? "text-dn" : "text-wa"
                  )}>
<span aria-hidden="true" className="desk-responsive-label">Est. net edge</span><div className="desk-responsive-value">                    {!isVal || edge == null ? <>— <span className="block text-xs font-normal">{missingEdgeHint(a.kind, fresh, f, spots?.[a.id], liveInputs?.[a.id])}</span></> : `${fmtPct(edge * 100, 1, true)} ${side}`}
                  </div></td>
                  <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Quote observed</span><div className="desk-responsive-value"><span>{fmtCentralTimestamp(m.fetchedAt)}</span>{!fresh && <span className="block text-xs text-muted-foreground">Not a current quote</span>}</div></td>
                  <td role="cell" title={`sha256 ${m.rulesSha256} · ${m.verificationNote}`}><span aria-hidden="true" className="desk-responsive-label">Rules</span><div className="desk-responsive-value">
                    <span className={m.mappingVerified ? "text-up" : "text-dn"}>
                      {m.mappingVerified ? "Verified" : "Unverified"}
                    </span>
                    <details className="instrument-audit">
                      <summary className="min-h-11 min-w-11">Audit details</summary>
                      <p className="break-all desk-num">SHA-256 {m.rulesSha256 || "unavailable"}</p>
                      <p>{m.verificationNote}</p>
                    </details>
                  </div></td>
                  <td role="cell" className="text-muted-foreground"><span aria-hidden="true" className="desk-responsive-label">Status</span><div className="desk-responsive-value">
                    {entry && f ? (
                      <span className={entry.side === "YES" ? "text-up" : "text-dn"}>
                        {entry.direction === "UP" ? "Up" : "Down"} · simulate {entry.side}
                      </span>
                    ) : (
                      !fresh ? <span className="instrument-snapshot">Snapshot only</span> : windowPhase(m.windowStart, m.windowEnd, now)
                    )}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
