import { useMemo } from "react";
import type { Tables } from "@/integrations/supabase/types";
import { fmtEt } from "@/lib/desk/format";
import { cn } from "@/lib/utils";

export type RecordRow = Tables<"records">;

function pUp(r: RecordRow): number | null {
  const inp = r.inputs as { pUp?: number } | null;
  return typeof inp?.pUp === "number" ? inp.pUp : null;
}

export function summarize(rows: RecordRow[]) {
  const scored = rows.filter((r) => !r.missed && r.direction && r.official_result != null && r.official_result !== "PENDING" && r.official_direction);
  const right = scored.filter((r) => r.direction === r.official_direction).length;
  const windows = new Set(rows.filter((r) => r.official_result != null && r.official_result !== "PENDING").map((r) => r.ticker)).size;
  const paper = rows.reduce((s, r) => s + (r.net_pnl ?? 0), 0);
  const tradeRows = rows.filter((r) => r.net_pnl != null);
  const trades = tradeRows.length;
  const tradeWins = tradeRows.filter((r) => r.net_pnl! > 0).length;
  return {
    scored: scored.length,
    right,
    checkpointAccuracy: scored.length ? right / scored.length : null,
    windows,
    paper,
    trades,
    tradeWins,
    tradeWinRate: trades ? tradeWins / trades : null,
  };
}

function toCsv(rows: RecordRow[]) {
  const head = ["window_end", "ticker", "minute", "asset", "missed", "called", "signal", "p_up", "p_yes", "edge", "yes_ask", "no_ask", "spot", "reference", "official_result", "right", "paper_cents", "rules_sha256", "model_version", "captured_at"];
  const lines = rows.map((r) => {
    const right = r.official_direction && r.direction ? (r.direction === r.official_direction ? "yes" : "no") : "";
    return [r.window_end, r.ticker, r.minute, r.asset, r.missed, r.direction ?? "", r.signal, pUp(r) ?? "", r.probability ?? "", r.edge ?? "", r.yes_ask ?? "", r.no_ask ?? "", r.spot ?? "", r.reference ?? "", r.official_result, right, r.net_pnl != null ? (r.net_pnl * 100).toFixed(1) : "", r.rules_sha256 ?? "", r.model_version, r.captured_at]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(",");
  });
  return [head.join(","), ...lines].join("\n");
}

export function TrackRecord({ rows, asset, onlyAsset, onOnlyAsset, onClear, clearedAt }: {
  rows: RecordRow[];
  asset: string;
  onlyAsset: boolean;
  onOnlyAsset: (v: boolean) => void;
  onClear: () => void;
  clearedAt: number | null;
}) {
  const view = useMemo(() => rows.filter((r) => (!onlyAsset || r.asset === asset) && (!clearedAt || Date.parse(r.captured_at) >= clearedAt)), [rows, onlyAsset, asset, clearedAt]);
  const s = summarize(view);

  const exportCsv = () => {
    const blob = new Blob([toCsv(view)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kalshi-edge-predictions-${new Date().toISOString().slice(0, 16)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <div className="desk-card">
        <div className="desk-label">Track record</div>
        <dl className="desk-num mt-2 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Paper trade win rate</dt><dd>{s.tradeWinRate == null ? "—" : `${(s.tradeWinRate * 100).toFixed(1)}%`} <span className="text-xs text-muted-foreground">({s.tradeWins}/{s.trades})</span></dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Directional checkpoint accuracy</dt><dd>{s.checkpointAccuracy == null ? "—" : `${(s.checkpointAccuracy * 100).toFixed(1)}%`} <span className="text-xs text-muted-foreground">({s.right}/{s.scored})</span></dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Settled windows evaluated</dt><dd>{s.windows}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Paper trades</dt><dd>{s.trades}</dd></div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Paper PnL</dt>
            <dd className={s.paper > 0 ? "text-up" : s.paper < 0 ? "text-dn" : ""}>{s.paper >= 0 ? "+" : "−"}{Math.abs(s.paper * 100).toFixed(1)}¢ · {s.paper >= 0 ? "+" : "−"}${Math.abs(s.paper).toFixed(2)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          Checkpoint accuracy grades recorded directional checkpoints against Kalshi's official settlement; it is not a trading win rate. Paper-trade win rate counts only settled paper trades with recorded PnL. Paper PnL counts BUY signals, 1 contract at the ask plus fees.
        </p>
      </div>
      <div className="desk-card overflow-hidden p-0 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <div className="desk-label">Prediction log</div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input type="checkbox" className="accent-wa" checked={onlyAsset} onChange={(e) => onOnlyAsset(e.target.checked)} />
              {asset} only
            </label>
            <button type="button" onClick={exportCsv} className="rounded-md border border-border px-2 py-1 text-[11px] hover:bg-secondary">Export CSV</button>
            <button type="button" onClick={onClear} className="rounded-md border border-border px-2 py-1 text-[11px] hover:bg-secondary" title="Hides earlier rows on this device; the server log is never deleted">Clear</button>
          </div>
        </div>
        <div className="mt-2 max-h-96 overflow-auto">
          <table className="desk-table w-full">
            <thead className="sticky top-0 bg-card">
              <tr><th>Window</th><th>At (min)</th><th>Asset</th><th>Called</th><th>P(up)</th><th>Official result</th><th>Right?</th><th>Paper ¢</th></tr>
            </thead>
            <tbody>
              {view.length === 0 && (
                <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No checkpoints captured yet. Keep the desk open: the next one records at the 3, 6, 9 or 12 minute mark.</td></tr>
              )}
              {view.slice(0, 200).map((r) => {
                const p = pUp(r);
                const right = r.official_direction && r.direction ? r.direction === r.official_direction : null;
                return (
                  <tr key={r.id} className={cn(r.missed && "opacity-50")}>
                    <td title={r.ticker}>{fmtEt(Date.parse(r.window_end))}</td>
                    <td>{r.minute}{r.missed && <span className="ml-1 text-wa">missed</span>}</td>
                    <td>{r.asset}</td>
                    <td>
                      {r.direction ? <span className={r.direction === "UP" ? "text-up" : "text-dn"}>{r.direction}</span> : "—"}
                      {r.signal !== "NO BET" && <span className="ml-1 text-wa">{r.signal}</span>}
                    </td>
                    <td>{p == null ? "—" : `${(p * 100).toFixed(1)}%`}</td>
                    <td className={r.official_result === "YES" ? "text-up" : r.official_result === "NO" ? "text-dn" : "text-muted-foreground"}>{r.official_result}</td>
                    <td>{right == null ? "—" : right ? <span className="text-up">✓</span> : <span className="text-dn">✗</span>}</td>
                    <td className={r.net_pnl == null ? "text-muted-foreground" : r.net_pnl >= 0 ? "text-up" : "text-dn"}>{r.net_pnl == null ? "—" : `${r.net_pnl >= 0 ? "+" : ""}${(r.net_pnl * 100).toFixed(1)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
