import { useQuery } from "@tanstack/react-query";
import { getMinuteSignals } from "@/lib/minute-signals.functions";
import { fmtEt } from "@/lib/desk/format";
import { ASSETS } from "@/lib/desk/assets";
import { currentClosingEstimate } from "@/lib/desk/closing-estimate";
import type { MarketView } from "@/lib/desk/types";

export function MinuteSignals({ markets, now }: { markets: MarketView[]; now: number }) {
  const q = useQuery({ queryKey: ["scheduled-minute-signals"], queryFn: () => getMinuteSignals(), refetchInterval: 10_000, staleTime: 0 });
  const rows = q.isError ? [] : q.data ?? [];
  return (
    <section className="desk-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="desk-label">15-minute closing predictions</div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">Scheduled research updates every minute</span>
          {q.isError && <button type="button" disabled={q.isFetching} onClick={() => void q.refetch()} className="min-h-11 rounded-md border border-border px-3 text-xs hover:bg-secondary disabled:opacity-50">{q.isFetching ? "Retrying…" : "Retry snapshot"}</button>}
        </div>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">This is the model’s closing estimate, not its track record. If fresh evidence is missing, Horizon shows no estimate or signal.</p>
      {q.isError && <p role="alert" className="mt-2 text-xs text-wa">Closing-prediction snapshot unavailable. Rows show NO SIGNAL until a verified snapshot loads.</p>}
      <div className="mt-2 overflow-x-auto">
        <table role="table" className="desk-responsive-table desk-table w-full">
          <thead role="rowgroup"><tr role="row"><th role="columnheader">Asset</th><th role="columnheader">Expected close</th><th role="columnheader">Est. probability</th><th role="columnheader">Observed (CT)</th><th role="columnheader">Closes (CT)</th><th role="columnheader">Paper signal</th><th role="columnheader">Evidence</th></tr></thead>
          <tbody role="rowgroup">{ASSETS.map(a => {
            const s = rows.find(x => x.asset === a.id);
            const market = markets.find(x => x.asset === a.id);
            const d = currentClosingEstimate(s, market, now);
            return <tr role="row" key={a.id}>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Asset</span><div className="desk-responsive-value">{a.label}</div></td>
              <td role="cell" className={d.direction === "UP" ? "text-up font-bold" : d.direction === "DOWN" ? "text-dn font-bold" : "text-muted-foreground"}><span aria-hidden="true" className="desk-responsive-label">Expected close</span><div className="desk-responsive-value">{d.direction}</div></td>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Est. probability</span><div className="desk-responsive-value">{d.probability === null ? "—" : `${(d.probability * 100).toFixed(1)}%`}</div></td>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Observed (CT)</span><div className="desk-responsive-value">{d.current && s?.observedAt != null ? fmtEt(s.observedAt) : "—"}</div></td>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Closes (CT)</span><div className="desk-responsive-value">{market && Number.isFinite(market.windowEnd) && now < market.windowEnd ? fmtEt(market.windowEnd) : "—"}</div></td>
              <td role="cell"><span aria-hidden="true" className="desk-responsive-label">Paper signal</span><div className="desk-responsive-value">{d.current && !s?.researchOnly ? s?.signal ?? "NO SIGNAL" : "NO SIGNAL"}</div></td>
              <td role="cell" className="text-muted-foreground"><span aria-hidden="true" className="desk-responsive-label">Evidence</span><div className="desk-responsive-value">{q.isPending ? "Loading" : q.isError ? "Snapshot unavailable" : d.reason}</div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
