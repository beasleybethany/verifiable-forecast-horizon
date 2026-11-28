import { useQuery } from "@tanstack/react-query";
import { getMinuteSignals } from "@/lib/minute-signals.functions";
import { fmtEt } from "@/lib/desk/format";
import { ASSETS } from "@/lib/desk/assets";
import { closingDirection } from "@/lib/desk/closing-direction";

export function MinuteSignals() {
  const q = useQuery({ queryKey: ["scheduled-minute-signals"], queryFn: () => getMinuteSignals(), refetchInterval: 10_000, staleTime: 0 });
  const rows = q.isError ? [] : q.data ?? [];
  const scheduledAt = rows[0]?.scheduledAt;
  return (
    <section className="desk-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="desk-label">15-minute closing predictions</div>
        <span className="text-xs text-muted-foreground">{scheduledAt == null ? "No verified scheduled snapshot" : `Scheduled ${fmtEt(scheduledAt)} CT`}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">Estimated direction at official settlement, refreshed from scheduled worker snapshots. Research probabilities may be unvalidated; direction alone does not establish positive net edge. Entry gates and the original checkpoint accuracy benchmark are unchanged.</p>
      <div className="mt-2 overflow-x-auto">
        <table className="desk-table w-full">
          <thead><tr><th>Asset</th><th>Expected close</th><th>Est. probability</th><th>Closes (CT)</th><th>Paper signal</th><th>Evidence</th></tr></thead>
          <tbody>{ASSETS.map(a => {
            const s = rows.find(x => x.asset === a.id);
            const d = closingDirection(s?.pUp, s?.quality);
            return <tr key={a.id}>
              <td>{a.label}</td>
              <td className={d.direction === "UP" ? "text-up font-bold" : d.direction === "DOWN" ? "text-dn font-bold" : "text-muted-foreground"}>{d.direction}</td>
              <td>{d.probability === null ? "—" : `${(d.probability * 100).toFixed(1)}%`}</td>
              <td>{s?.windowEnd == null ? "—" : fmtEt(s.windowEnd)}</td>
              <td>{d.probability === null ? "NO SIGNAL" : s?.signal ?? "NO SIGNAL"}</td>
              <td className="text-muted-foreground">{s?.reason ?? (q.isPending ? "Loading" : "Unavailable")}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
