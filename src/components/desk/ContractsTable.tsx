import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { signalLabel, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { fmtCents, fmtClock, fmtPct, windowPhase } from "@/lib/desk/format";
import { cn } from "@/lib/utils";

export function ContractsTable({ markets, forecasts, now, onSelect, selected }: {
  markets: MarketView[];
  forecasts: Partial<Record<AssetId, ForecastResult>>;
  now: number;
  onSelect: (a: AssetId) => void;
  selected: AssetId;
}) {
  return (
    <section className="desk-card overflow-hidden p-0">
      <div className="flex items-center justify-between px-4 pt-3">
        <div className="desk-label">Verified contract windows</div>
        <span className="text-[11px] text-muted-foreground">Live from Kalshi · signed requests</span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="desk-table w-full">
          <thead>
            <tr>
              <th>Contract ticker</th><th>Window left</th><th>YES ask</th><th>NO ask</th><th>Est. YES edge (after costs)</th><th>Rules hash</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {markets.length === 0 && (
              <tr><td colSpan={7} className="py-6 text-center text-muted-foreground">No verified markets configured.</td></tr>
            )}
            {ASSETS.map((a) => {
              const m = markets.find((x) => x.asset === a.id);
              if (!m) return null;
              const f = forecasts[a.id];
              const e = f?.edgeYes ?? null;
              return (
                <tr key={m.ticker} onClick={() => onSelect(a.id)} className={cn("cursor-pointer hover:bg-secondary", selected === a.id && "bg-secondary")}>
                  <td title={m.title}>{m.ticker}</td>
                  <td>{fmtClock(m.windowEnd - now)}</td>
                  <td className="text-up">{fmtCents(m.yesAsk)}</td>
                  <td className="text-dn">{fmtCents(m.noAsk)}</td>
                  <td className={cn(e == null ? "text-muted-foreground" : e >= 0.05 ? "text-up" : e < 0 ? "text-dn" : "")}>{e == null ? (a.kind === "commodity" ? "no spot feed" : "—") : fmtPct(e * 100, 1, true)}</td>
                  <td title={`sha256 ${m.rulesSha256} · ${m.verificationNote}`}>
                    <span className={m.mappingVerified ? "text-up" : "text-dn"}>{m.mappingVerified ? "Verified" : "Unverified"}</span>
                    <span className="ml-1 text-muted-foreground">{m.rulesSha256.slice(0, 8)}</span>
                  </td>
                  <td className="text-muted-foreground">{f?.signal.startsWith("ENTER") ? <span className={f.signal === "ENTER YES" ? "text-up" : "text-dn"}>{signalLabel(f.signal, m.yesDirection)}</span> : windowPhase(m.windowStart, m.windowEnd, now)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
