import { useEffect, useState } from "react";
import { DEFAULT_CONFIG } from "@/lib/desk/forecast";
import { researchRulesLabel } from "@/lib/desk/research-rules-label";
import type { DeskState } from "@/lib/desk/types";
import type { FeedStatus, SpotView } from "@/hooks/useSpotFeeds";
import type { Tables } from "@/integrations/supabase/types";

export function FooterPanels({ state, spot, feeds, clockOffset, retry, lastError, incidents, audits, diagnosticsUnavailable = false }: {
  diagnosticsUnavailable?: boolean;
  state: DeskState | null;
  spot: SpotView | undefined;
  feeds: FeedStatus[];
  clockOffset: number;
  retry: number;
  lastError: string | null;
  incidents: Tables<"incidents">[];
  audits: Pick<Tables<"oracle_audit">, "id" | "ticker" | "received_at" | "result" | "rules_sha256" | "source_url">[];
}) {
  const [open, setOpen] = useState(false);
  // SSR can paint an actionable-looking button before React has attached events.
  // Keep it disabled until hydration, rather than silently dropping the first tap.
  const [interactive, setInteractive] = useState(false);
  useEffect(() => { setInteractive(true); }, []);
  const diag = {
    backend: state && { kalshiAuth: state.kalshiAuth, signedRequests: state.signedRequests, serverLatencyMs: state.latencyMs, clockOffsetMs: Math.round(clockOffset), retry, lastError, checkpointsWritten: state.checkpointsWritten, settlementsWritten: state.settlementsWritten, errors: state.errors },
    feeds: feeds.map((f) => ({ ...f, ...(spot?.sources.find((s) => s.source === f.source) ?? {}) })),
    markets: state?.markets.map((m) => ({ ticker: m.ticker, status: m.status, reference: m.reference, yesAsk: m.yesAsk, noAsk: m.noAsk, yesDirection: m.yesDirection, mappingVerified: m.mappingVerified, note: m.verificationNote, rulesSha256: m.rulesSha256, sourceUrl: m.sourceUrl })),
    recentSettlementEvidence: audits,
    incidents: incidents.map((i) => ({ at: i.occurred_at, source: i.source, message: i.message })),
  };
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <div className="desk-card text-xs leading-relaxed">
        <div className="desk-label mb-1">Research rules</div>
        {researchRulesLabel(DEFAULT_CONFIG)} Public dashboard: read-only. Live execution: disabled. Requires verified YES/NO mapping, official market metadata, fresh feed data, and accurate fees.
      </div>
      <div className="desk-card text-xs leading-relaxed">
        <div className="desk-label mb-1">Data integrity</div>
        Indicative top-of-book REST quotes are not guaranteed executable. A spot exchange median is not the official settlement index.
      </div>
      <div className="desk-card text-xs">
        <div className="desk-label mb-1">Backend snapshot</div>
        {diagnosticsUnavailable && <p role="status" className="mt-2 text-xs text-wa">Research diagnostics unavailable.</p>}
        <button type="button" disabled={!interactive} onClick={() => setOpen((v) => !v)} aria-expanded={open} className="min-h-11 min-w-11 rounded-md border border-border px-2 py-1 text-[11px] hover:bg-secondary">
          {open ? "Hide diagnostics" : "Show diagnostics"}
        </button>
        <p className="mt-2 text-[11px] text-muted-foreground">Raw state, feed latencies and incidents. API secrets are never sent to the browser.</p>
        <div className="mt-3 space-y-2 border-t border-border pt-2">
          <div className="desk-label">Spot feed freshness</div>
          {feeds.map((feed) => {
            const source = spot?.sources.find((item) => item.source === feed.source);
            const age = source ? Math.max(0, source.ageMs) / 1000 : null;
            return (
              <div key={feed.source} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="capitalize text-foreground">{feed.source}</span>
                <span className="text-right text-muted-foreground">
                  {source == null
                    ? "No exchange event received"
                    : source.live
                      ? `Fresh · ${age!.toFixed(1)}s · ${source.latencyMs == null ? "latency unavailable" : `${source.latencyMs}ms latency`}`
                      : `Stale · ${age!.toFixed(1)}s · ${source.latencyMs == null ? "latency unavailable" : `${source.latencyMs}ms latency`}`}
                  <span className="ml-1">· socket {feed.connected ? "connected" : "disconnected"}</span>
                </span>
              </div>
            );
          })}
          <p className="text-[10px] leading-relaxed text-muted-foreground">Freshness uses exchange-event age and receive latency. A connected socket alone does not mean its market data is fresh. Feed values update continuously.</p>
        </div>
      </div>
      {open && (
        <pre className="desk-card desk-num max-h-96 overflow-auto text-[11px] leading-snug md:col-span-3">{JSON.stringify(diag, null, 2)}</pre>
      )}
    </section>
  );
}
