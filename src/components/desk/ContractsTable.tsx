import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { hasFreshMarketQuote, signalLabel, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { fmtCents, fmtCentralTimestamp, fmtClock, fmtPct, windowPhase } from "@/lib/desk/format";
import { cn } from "@/lib/utils";

export function ContractsTable({ markets, forecasts, now, onSelect, selected }: {
  markets: MarketView[];
  forecasts: Partial<Record<AssetId, ForecastResult>>;
  now: number;
  onSelect: (a: AssetId) => void;
  selected: AssetId;
}) {
  // Sort descending by validated net edge; nulls stay at the bottom without NaN comparisons.
  const sortedAssets = [...ASSETS].sort((a, b) => {
    const fA = forecasts[a.id];
    const fB = forecasts[b.id];
    const edgeA = fA?.modelValidated ? fA.netEdge : null;
    const edgeB = fB?.modelValidated ? fB.netEdge : null;

    if (edgeA == null && edgeB == null) return 0;
    if (edgeA == null) return 1;
    if (edgeB == null) return -1;
    return edgeB - edgeA;
  });

  return (
    <section className="desk-card overflow-hidden p-0">
      <div className="flex items-center justify-between px-4 pt-3">
        <div className="desk-label">Verified contract windows</div>
        <span className="text-[11px] text-muted-foreground">Kalshi quote snapshots</span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="desk-table w-full">
          <thead>
            <tr>
              <th>Contract ticker</th>
              <th>Window left</th>
              <th>YES ask</th>
              <th>NO ask</th>
              <th>Est. Net edge (after costs)</th>
              <th>Quote observed</th>
              <th>Rules</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {markets.length === 0 && (
              <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No verified active contracts returned.</td></tr>
            )}
            {sortedAssets.map((a) => {
              const m = markets.find((x) => x.asset === a.id);
              if (!m) return null;
              const fresh = hasFreshMarketQuote(m.fetchedAt, now) && m.windowEnd > now && ["active", "open"].includes(m.status);
              const f = forecasts[a.id];
              const go = !!f?.signal.startsWith("ENTER");
              const isVal = !!f?.modelValidated;
              const edge = isVal ? f?.netEdge ?? null : null;
              const side = f?.side ?? "";

              return (
                <tr
                  key={m.ticker}
                  onClick={() => onSelect(a.id)}
                  className={cn(
                    "cursor-pointer hover:bg-secondary",
                    selected === a.id && "bg-secondary",
                    go && "bg-up/10 font-medium"
                  )}
                >
                  <td title={m.title}>
                    {go && <span className="text-up font-bold">● </span>}
                    {m.ticker}
                    {a.kind === "commodity" && <span className="block text-xs text-muted-foreground">Market data only</span>}
                  </td>
                  <td>{fmtClock(m.windowEnd - now)}</td>
                  <td className="text-up">{fmtCents(m.yesAsk)}</td>
                  <td className="text-dn">{fmtCents(m.noAsk)}</td>
                  <td className={cn(
                    edge == null ? "text-muted-foreground" : edge >= 0.065 ? "text-up font-semibold" : edge < 0 ? "text-dn" : "text-wa"
                  )}>
                    {!isVal || edge == null ? "—" : `${fmtPct(edge * 100, 1, true)} ${side}`}
                  </td>
                  <td><span>{fmtCentralTimestamp(m.fetchedAt)}</span>{!fresh && <span className="block text-xs text-muted-foreground">Not a current quote</span>}</td>
                  <td title={`sha256 ${m.rulesSha256} · ${m.verificationNote}`}>
                    <span className={m.mappingVerified ? "text-up" : "text-dn"}>
                      {m.mappingVerified ? "Verified" : "Unverified"}
                    </span>
                    <span className="ml-1 text-muted-foreground">{m.rulesSha256.slice(0, 8)}</span>
                  </td>
                  <td className="text-muted-foreground">
                    {f?.signal.startsWith("ENTER") ? (
                      <span className={f.signal === "ENTER YES" ? "text-up" : "text-dn"}>
                        {signalLabel(f.signal, m.yesDirection)}
                      </span>
                    ) : (
                      windowPhase(m.windowStart, m.windowEnd, now)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
