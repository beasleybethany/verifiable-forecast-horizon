import { useEffect, useState } from "react";
import { hasFreshMarketQuote } from "@/lib/desk/forecast";
import { capturePracticeTrade, practiceCost, practiceOutcome, parsePracticeTrades, mergePracticeBackup, serializePracticeBackup, PRACTICE_BACKUP_BYTES, PRACTICE_LOG_LIMIT, type PracticeSide, type PracticeTrade } from "@/lib/desk/practice-trades";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

const STORAGE = "horizon.practice-trades.v1";
const central = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });

export function PracticeTrades({ market, now, enabled, feeVerified, records, recordsStatus = "success", blockedReason }: {
  market: MarketView | undefined; now: number; enabled: boolean; feeVerified: boolean; records: readonly PublicRecord[];
  recordsStatus?: "pending" | "error" | "success"; blockedReason?: string;
}) {
  const [trades, setTrades] = useState<PracticeTrade[]>([]);
  const [storage, setStorage] = useState<"loading" | "ready" | "unavailable">("loading");
  const [message, setMessage] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const [importing, setImporting] = useState(false);
  function saveBackup() {
    try {
      const current = parsePracticeTrades(localStorage.getItem(STORAGE));
      if (!current.length) { setBackupMessage("There are no practice entries to back up."); return; }
      const url = URL.createObjectURL(new Blob([serializePracticeBackup(current)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "horizon-practice-backup.json";
      document.body.append(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
      setBackupMessage("Check your downloads for the practice backup.");
    } catch { setBackupMessage("Couldn’t create the backup."); }
  }
  async function importBackup(file: File | undefined) {
    if (!file || importing) return;
    setImporting(true);
    try {
      if (file.size > PRACTICE_BACKUP_BYTES) { setBackupMessage("This file is too large for a practice backup. Nothing was changed."); return; }
      const raw = await file.text();
      const result = mergePracticeBackup(raw, localStorage.getItem(STORAGE));
      if ("error" in result) { setBackupMessage(result.error); return; }
      if (result.added) localStorage.setItem(STORAGE, JSON.stringify(result.entries));
      setTrades(result.entries);
      setBackupMessage(`Added ${result.added} · Skipped ${result.skipped} matching contracts. Existing entries kept.`);
    } catch { setBackupMessage("Couldn’t import the backup. Nothing was changed."); }
    finally { setImporting(false); }
  }
  useEffect(() => {
    try { setTrades(parsePracticeTrades(localStorage.getItem(STORAGE))); setStorage("ready"); }
    catch { setStorage("unavailable"); }
  }, []);
  const yes = enabled ? capturePracticeTrade(market, "YES", now, feeVerified) : null;
  const no = enabled ? capturePracticeTrade(market, "NO", now, feeVerified) : null;
  const already = trades.some(t => t.ticker === market?.ticker);
  const logFull = trades.length >= PRACTICE_LOG_LIMIT;
  const pauseReason = blockedReason ?? (!market ? "No current Kalshi contract quote for this asset."
    : !market.mappingVerified || !market.rulesSha256 ? "Horizon hasn’t verified this contract’s YES and NO rules."
    : !["active", "open"].includes(market.status) || !(market.windowStart <= now && now < market.windowEnd) ? "This contract is not open. Wait for the next one."
    : !hasFreshMarketQuote(market.fetchedAt, now) ? "The Kalshi quote is out of date. Wait for a fresh quote."
    : "Neither side has a qualifying asking price within the practice cost limit.");
  const entries = trades.map(trade => ({ trade, result: practiceOutcome(trade, records) }));
  const scored = entries.filter(({ result }) => result !== null).length;
  const awaiting = entries.length - scored;
  function add(side: PracticeSide) {
    const t = enabled ? capturePracticeTrade(market, side, Date.now(), feeVerified) : null;
    if (!t) { setMessage("Quote is no longer current. Nothing was saved."); return; }
    try {
      const current = parsePracticeTrades(localStorage.getItem(STORAGE));
      if (current.some(row => row.ticker === t.ticker)) { setTrades(current); setMessage("A practice trade is already saved for this contract."); return; }
      if (current.length >= PRACTICE_LOG_LIMIT) { setMessage("This browser’s practice log is full. Existing entries were kept."); return; }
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
    <p className="text-sm text-muted-foreground">Try one contract at the current asking price, including estimated costs. No order is sent. These entries stay in this browser and don’t count toward Horizon’s results.</p>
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
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={storage !== "ready" || !yes || already || logFull} onClick={() => add("YES")} className="min-h-11 rounded-md border border-border px-2 py-2 text-sm disabled:opacity-50">Practice YES{yes ? ` · ${practiceCost(yes)}¢ estimated cost` : ""}</button>
        <button type="button" disabled={storage !== "ready" || !no || already || logFull} onClick={() => add("NO")} className="min-h-11 rounded-md border border-border px-2 py-2 text-sm disabled:opacity-50">Practice NO{no ? ` · ${practiceCost(no)}¢ estimated cost` : ""}</button>
      </div>
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </div>
    {storage === "ready" && <section aria-label="Saved practice entries" className="space-y-2">
      <h4 className="font-semibold">Saved in this browser</h4>
      <details className="rounded-md border border-border px-3 text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">Back up or move your practice log</summary>
        <p className="text-muted-foreground">Safari and the Home Screen app may have separate logs. Save a file here, then open it from the other copy of Horizon. Horizon doesn’t upload the file or replace existing entries. Imported entries aren’t verified live captures.</p>
        <div className="my-2 flex flex-wrap gap-2">
          <button type="button" className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50" disabled={!trades.length} onClick={saveBackup}>Download backup</button>
          <label className="relative inline-flex min-h-11 items-center rounded-md border border-border px-3 focus-within:outline focus-within:outline-2">
            {importing ? "Reading backup…" : "Import backup"}
            <input type="file" aria-label="Import practice backup" disabled={importing} accept=".json,application/json" className="absolute inset-0 w-full cursor-pointer opacity-0" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void importBackup(file); }} />
          </label>
        </div>
        <p role="status" className="mb-2">{backupMessage}</p>
      </details>
      {entries.length === 0 ? <p className="text-sm text-muted-foreground">No practice trades saved.</p> : <>
        {recordsStatus === "success"
          ? <p className="text-sm">{scored} scored · {awaiting} waiting for an official result</p>
          : <p className="text-sm">{recordsStatus === "pending" ? "Checking official results…" : "Couldn’t refresh official results. Unverified entries have not been scored."}</p>}
        <ul className="space-y-2">
          {entries.map(({ trade: t, result }) => {
            const pnl = result === null ? null : (result === t.side ? 100 : 0) - practiceCost(t);
            const label = pnl !== null ? `${pnl > 0 ? "Win" : pnl < 0 ? "Loss" : "Break-even"} · official ${result} · ${pnl > 0 ? "+" : ""}${pnl}¢ simulated`
              : recordsStatus === "error" ? "Official result unavailable"
              : recordsStatus === "pending" ? "Checking official result…"
              : "Waiting for a matching official result";
            return <li key={t.ticker} className="rounded-md border border-border p-3 text-sm">
              <p className="font-medium">{t.asset} · Practice {t.side}{t.imported ? " · Imported" : ""}</p>
              <p>{label}</p>
              <details className="mt-2 text-xs text-muted-foreground">
                <summary className="cursor-pointer py-2">Entry details</summary>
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
