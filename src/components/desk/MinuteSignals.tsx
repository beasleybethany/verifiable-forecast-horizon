import { useQuery } from "@tanstack/react-query";
import { getMinuteSignals } from "@/lib/minute-signals.functions";
import { fmtEt } from "@/lib/desk/format";
import { ASSETS } from "@/lib/desk/assets";

export function MinuteSignals() {
  const q = useQuery({ queryKey:["scheduled-minute-signals"], queryFn:()=>getMinuteSignals(), refetchInterval:10_000, staleTime:0 });
  const rows = q.isError ? [] : q.data ?? [];
  const scheduledAt = rows[0]?.scheduledAt;
  return (
    <section className="desk-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="desk-label">Every-minute research signals</div>
        <span className="text-xs text-muted-foreground">{scheduledAt == null ? "No verified scheduled snapshot" : `Scheduled ${fmtEt(scheduledAt)} CT`}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">Cloud-worker snapshots each minute, including when the website is closed. Contracts still settle every 15 minutes. Extra-minute probabilities are experimental; the original 3/6/9/12 accuracy benchmark and entry gates are unchanged.</p>
      <div className="mt-2 overflow-x-auto">
        <table className="desk-table w-full">
          <thead><tr><th>Asset</th><th>Bias</th><th>P(UP)</th><th>Call</th><th>Evidence</th></tr></thead>
          <tbody>{ASSETS.map(a=>{
            const s=rows.find(x=>x.asset===a.id);
            const p=s?.pUp ?? null;
            return <tr key={a.id}><td>{a.label}</td><td>{p===null?"—":p>=0.5?"UP":"DOWN"}</td><td>{p===null?"—":`${(p*100).toFixed(1)}%`}</td><td>{s?.signal ?? "NO SIGNAL"}</td><td className="text-muted-foreground">{s?.reason ?? (q.isPending ? "Loading" : "Unavailable")}</td></tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
