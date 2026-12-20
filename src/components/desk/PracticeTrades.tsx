import { useEffect, useState } from "react";
import { capturePracticeTrade, practiceCost, practiceOutcome, parsePracticeTrades, type PracticeSide, type PracticeTrade } from "@/lib/desk/practice-trades";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

const STORAGE = "horizon.practice-trades.v1";
const central = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });

export function PracticeTrades({ market, now, enabled, feeVerified, records }: {
  market: MarketView | undefined; now: number; enabled: boolean; feeVerified: boolean; records: readonly PublicRecord[];
}) {
  const [trades, setTrades] = useState<PracticeTrade[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    try { setTrades(parsePracticeTrades(localStorage.getItem(STORAGE))); setReady(true); }
    catch { setMessage("Browser storage is unavailable. Practice trades cannot be saved."); }
  }, []);
  const yes = enabled ? capturePracticeTrade(market, "YES", now, feeVerified) : null;
  const no = enabled ? capturePracticeTrade(market, "NO", now, feeVerified) : null;
  const already = trades.some(t => t.ticker === market?.ticker);
  function add(side: PracticeSide) {
    const t = enabled ? capturePracticeTrade(market, side, Date.now(), feeVerified) : null;
    if (!t) { setMessage("Quote is no longer current. Nothing was saved."); return; }
    try {
      const current = parsePracticeTrades(localStorage.getItem(STORAGE));
      if (current.some(row => row.ticker === t.ticker)) { setTrades(current); setMessage("A practice trade is already saved for this contract."); return; }
      if (current.length >= 50) { setMessage("This browser’s practice log is full. Existing entries were kept."); return; }
      const next = [t, ...current];
      localStorage.setItem(STORAGE, JSON.stringify(next));
      setTrades(next);
      setMessage("Practice trade saved. No order was sent.");
    } catch { setMessage("Practice trade could not be saved. No order was sent."); }
  }
  return <section className="desk-card space-y-3" aria-label="Practice trades">
    <h3 className="text-base font-semibold">Practice trades</h3>
    <p className="text-sm text-muted-foreground">Pretend money only. Pick one contract at a fresh quoted ask with estimated fees and a slippage allowance. This is not a Horizon signal or a confirmed fill. Entries stay in this browser and do not count toward the verified track record.</p>
    {market && <p className="break-all text-xs text-muted-foreground">{market.ticker}</p>}
    {!yes && !no && <p className="text-sm">No fresh, verified quote for this asset. Practice entry is paused.</p>}
    {already && <p className="text-sm">A practice trade for this contract is already saved.</p>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <button type="button" disabled={!ready || !yes || already} onClick={() => add("YES")} className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-50">Practice YES{yes ? ` · ${practiceCost(yes)}¢ estimated cost` : ""}</button>
      <button type="button" disabled={!ready || !no || already} onClick={() => add("NO")} className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-50">Practice NO{no ? ` · ${practiceCost(no)}¢ estimated cost` : ""}</button>
    </div>
    {message && <p role="status" className="text-sm">{message}</p>}
    {trades.length === 0 ? <p className="text-sm text-muted-foreground">No practice trades saved.</p> : <ul className="space-y-2">
      {trades.map(t => {
        const outcome = practiceOutcome(t, records);
        const pnl = outcome === null ? null : (outcome === t.side ? 100 : 0) - practiceCost(t);
        return <li key={t.ticker} className="rounded-md border border-border p-2 text-sm">
          <p className="break-all font-medium">{t.ticker} · {t.side}</p>
          <p className="text-xs text-muted-foreground">{central.format(t.captured)} · Ask {t.price}¢ + estimated fee {t.fee}¢ + allowance {t.allowance}¢</p>
          <p>{pnl === null ? "Waiting for a matching official result" : `Official ${outcome} · simulated P&L ${pnl > 0 ? "+" : ""}${pnl}¢`}</p>
        </li>;
      })}
    </ul>}
  </section>;
}
