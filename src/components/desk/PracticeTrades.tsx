import { useEffect, useState } from "react";
import { hasFreshMarketQuote } from "@/lib/desk/forecast";
import { capturePracticeTrade, practiceCost, practiceOutcome, parsePracticeTrades, type PracticeSide, type PracticeTrade } from "@/lib/desk/practice-trades";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

const STORAGE = "horizon.practice-trades.v1";
const UNRESOLVED_AFTER_MS = 2 * 60 * 60 * 1000;
const central = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });

export function PracticeTrades({ market, now, enabled, feeVerified, records, recordsStatus = "success", blockedReason }: {
  market: MarketView | undefined; now: number; enabled: boolean; feeVerified: boolean; records: readonly PublicRecord[];
  recordsStatus?: "pending" | "error" | "success"; blockedReason?: string;
}) {
  const [trades, setTrades] = useState<PracticeTrade[]>([]);
  const [storage, setStorage] = useState<"loading" | "ready" | "unavailable">("loading");
  const [message, setMessage] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    function refresh() {
      try { setTrades(parsePracticeTrades(localStorage.getItem(STORAGE))); setStorage("ready"); }
      catch { setStorage("unavailable"); }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === STORAGE || event.key === null) refresh();
    }
    refresh();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const yes = enabled ? capturePracticeTrade(market, "YES", now, feeVerified) : null;
  const no = enabled ? capturePracticeTrade(market, "NO", now, feeVerified) : null;
  const already = trades.some(t => t.ticker === market?.ticker);
  const logFull = trades.length >= 50;
  const pauseReason = blockedReason ?? (!market ? "No current Kalshi contract quote for this asset."
    : !market.mappingVerified || !market.rulesSha256 ? "Horizon hasn’t verified this contract’s YES and NO rules."
    : !["active", "open"].includes(market.status) || !(market.windowStart <= now && now < market.windowEnd) ? "This contract is not open. Wait for the next one."
    : !hasFreshMarketQuote(market.fetchedAt, now) ? "The Kalshi quote is out of date. Wait for a fresh quote."
    : "Neither side has a qualifying asking price within the practice cost limit.");
  const entries = trades.map(trade => {
    const result = practiceOutcome(trade, records);
    const unresolved = result === null && recordsStatus === "success" && now - trade.end >= UNRESOLVED_AFTER_MS;
    return { trade, result, unresolved };
  });
  const scored = entries.filter(({ result }) => result !== null).length;
  const unresolvedCount = entries.filter(row => row.unresolved).length;
  const awaiting = entries.length - scored - unresolvedCount;
  const visibleEntries = entries.filter(row => !hidden.includes(row.trade.ticker));
  const hiddenCount = entries.length - visibleEntries.length;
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
  return <section className="desk-card space-y-4" aria-label="Practice trades">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-semibold">Your practice trades</h3>
      <span className="forecast-research-badge">Pretend money only</span>
    </div>
    <p className="text-sm text-muted-foreground">Try one contract at the current asking price, including estimated costs. No order is sent. These entries stay in this browser. They don’t count toward Horizon’s model or market-favorite results.</p>
    <div className="rounded-lg border border-border bg-secondary/40 p-3">
      <h4 className="font-semibold">{storage === "loading" ? "Opening your practice log…"
        : storage === "unavailable" ? "Practice log unavailable"
        : already ? "Already saved for this contract"
        : logFull ? "Practice log is full"
        : yes || no ? "Ready to practice" : "New practice entries paused"}</h4>
      {storage === "unavailable" ? <p className="mt-1 text-sm">This browser isn’t allowing practice entries to be saved or read.</p>
        : storage === "ready" && !already && !logFull && !yes && !no && <p className="mt-1 text-sm">{pauseReason}</p>}
      {storage === "ready" && logFull && <p className="mt-1 text-sm">This browser keeps up to 50 entries. Existing entries are unchanged.</p>}
      {market && <p className="mt-1 break-all text-xs text-muted-foreground">{market.ticker}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={storage !== "ready" || !yes || already || logFull} onClick={() => add("YES")} className="min-h-11 rounded-md border border-up/40 bg-up-soft px-2 py-2 text-sm text-up disabled:opacity-50">Practice YES{yes ? ` · ${practiceCost(yes)}¢ estimated cost` : ""}</button>
        <button type="button" disabled={storage !== "ready" || !no || already || logFull} onClick={() => add("NO")} className="min-h-11 rounded-md border border-dn/40 bg-dn-soft px-2 py-2 text-sm text-dn disabled:opacity-50">Practice NO{no ? ` · ${practiceCost(no)}¢ estimated cost` : ""}</button>
      </div>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </div>
    {storage === "ready" && <section aria-label="Saved practice entries" className="space-y-2">
      <h4 className="font-semibold">Saved in this browser</h4>
      {entries.length === 0 ? <p className="text-sm text-muted-foreground">No practice trades saved.</p> : <>
        {recordsStatus === "success"
          ? <p className="text-sm">{scored} scored · {awaiting} waiting for an official result{unresolvedCount > 0 ? ` · ${unresolvedCount} unresolved` : ""}</p>
          : <p className="text-sm">{recordsStatus === "pending" ? "Checking official results…" : "Couldn’t refresh official results. Unverified entries have not been scored."}</p>}
        {hiddenCount > 0 && <button type="button" className="min-h-11 underline text-sm" onClick={() => setHidden([])}>Show {hiddenCount} hidden {hiddenCount === 1 ? "entry" : "entries"}</button>}
        <ul className="space-y-2">
          {visibleEntries.map(({ trade: t, result, unresolved }) => {
            const pnl = result === null ? null : (result === t.side ? 100 : 0) - practiceCost(t);
            const label = pnl !== null ? `${pnl > 0 ? "Win" : pnl < 0 ? "Loss" : "Break-even"} · official ${result} · ${pnl > 0 ? "+" : ""}${pnl}¢ simulated`
              : recordsStatus === "error" ? "Official result unavailable"
              : recordsStatus === "pending" ? "Checking official result…"
              : unresolved ? "Unresolved — no exact matching official result in loaded records"
              : "Waiting for a matching official result";
            return <li key={t.ticker} className="rounded-md border border-border p-3 text-sm">
              <p className="font-medium">{t.asset} · Practice {t.side}</p>
              <p>{label}</p>
              {unresolved && <p className="mt-1 text-xs text-muted-foreground">This is not a loss. Horizon will score it if matching evidence appears.</p>}
              <p className="text-xs text-muted-foreground">Hiding an entry only changes this view; the saved trade and summary are unchanged.</p>
              <button type="button" className="min-h-11 underline text-xs" onClick={() => setHidden(current => [...current, t.ticker])}>Hide for this visit</button>
              <details className="mt-2 text-xs text-muted-foreground">
                <summary className="min-h-11 cursor-pointer py-3 underline">Entry details</summary>
                <p className="break-all">{t.ticker}</p>
                <p>{central.format(t.captured)} · Ask {t.price}¢ + estimated fee {t.fee}¢ + allowance {t.allowance}¢</p>
              </details>
            </li>;
          })}
        </ul>
      </>}
    </section>}
  </section>;
}
