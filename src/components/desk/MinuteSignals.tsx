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
      <p className="mt-1 text-[11px] text-muted-foreground">Estimated direction at settlement of the current contract. Research probabilities may be unvalidated; 99% is a model estimate, not a measured accuracy rate; direction alone is not evidence of positive net edge. Entry gates and the original checkpoint accuracy benchmark are unchanged.</p>
      {q.isError && <p role="alert" className="mt-2 text-xs text-wa">Closing-prediction snapshot unavailable. Rows show NO SIGNAL until a verified snapshot loads.</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="desk-table w-full">
          <thead><tr><th>Asset</th><th>Expected close</th><th>Est. probability</th><th>Observed (CT)</th><th>Closes (CT)</th><th>Paper signal</th><th>Evidence</th></tr></thead>
          <tbody>{ASSETS.map(a => {
            const s = rows.find(x => x.asset === a.id);
            const market = markets.find(x => x.asset === a.id);
            const d = currentClosingEstimate(s, market, now);
            return <tr key={a.id}>
              <td>{a.label}</td>
              <td className={d.direction === "UP" ? "text-up font-bold" : d.direction === "DOWN" ? "text-dn font-bold" : "text-muted-foreground"}>{d.direction}</td>
              <td>{d.probability === null ? "—" : `${(d.probability * 100).toFixed(1)}%`}</td>
              <td>{d.current && s?.observedAt != null ? fmtEt(s.observedAt) : "—"}</td>
              <td>{market && Number.isFinite(market.windowEnd) && now < market.windowEnd ? fmtEt(market.windowEnd) : "—"}</td>
              <td>{d.current && !s?.researchOnly ? s?.signal ?? "NO SIGNAL" : "NO SIGNAL"}</td>
              <td className="text-muted-foreground">{q.isPending ? "Loading" : q.isError ? "Snapshot unavailable" : d.reason}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
