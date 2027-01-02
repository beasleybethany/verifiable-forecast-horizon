import { useEffect, useState } from "react";
import { hasFreshMarketQuote } from "@/lib/desk/forecast";
import { capturePracticeTrade, practiceCost, practiceOutcome, parsePracticeTrades, type PracticeSide, type PracticeTrade } from "@/lib/desk/practice-trades";
import { advanceExitStudy, canStudy, newExitStudy, parseExitStudies, studyBid, studyKey, type ExitStudy } from "@/lib/desk/practice-exit";
import { protectionMeta, RISK_POLICY, trailingStopCents } from "@/lib/desk/risk-policy";
import type { MarketView } from "@/lib/desk/types";
import type { PublicRecord } from "@/lib/desk/public-research";

const STORAGE = "horizon.practice-trades.v1";
const STUDIES = "horizon.practice-exit-study.v1";
const TRIGGERS = {hard_stop:"Hard stop",stop_loss:"Stop loss",take_profit:"Take profit",trailing_stop:"Trailing stop"} as const;
const UNRESOLVED_AFTER_MS = 2 * 60 * 60 * 1000;
const central = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });

export function PracticeTrades({ market, now, enabled, feeVerified, records, recordsStatus = "success", blockedReason }: {
  market: MarketView | undefined; now: number; enabled: boolean; feeVerified: boolean; records: readonly PublicRecord[];
  recordsStatus?: "pending" | "error" | "success"; blockedReason?: string;
}) {
  const [trades, setTrades] = useState<PracticeTrade[]>([]);
  const [studies, setStudies] = useState<ExitStudy[]>([]);
  const [studyStorageError, setStudyStorageError] = useState(false);
  const [storage, setStorage] = useState<"loading" | "ready" | "unavailable">("loading");
  const [message, setMessage] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    function refresh() {
      try {
        const current=parsePracticeTrades(localStorage.getItem(STORAGE));
        setTrades(current); setStudies(parseExitStudies(localStorage.getItem(STUDIES),current)); setStorage("ready");
      }
      catch { setStorage("unavailable"); }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === STORAGE || event.key === STUDIES || event.key === null) refresh();
    }
    refresh();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const studyEnabled=enabled && !blockedReason;
  // Observe only actual fresh quotes while this route is open. No requests, orders, or retroactive fills.
  useEffect(() => {
    if (storage !== "ready") return;
    try {
      const currentTrades=parsePracticeTrades(localStorage.getItem(STORAGE));
      const current=parseExitStudies(localStorage.getItem(STUDIES),currentTrades);
      const updated=current.map(study=>{
        const t=currentTrades.find(row=>studyKey(row)===study.key);
        return t ? advanceExitStudy(t,study,market,now,studyEnabled,feeVerified) : study;
      });
      if (updated.some((row,i)=>row!==current[i])) {
        localStorage.setItem(STUDIES,JSON.stringify(updated)); setStudies(updated);
      }
    } catch { setStudyStorageError(true); }
  }, [market,now,studyEnabled,feeVerified,storage,trades]);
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
  const visibleEntries = entries.filter(row => !row.unresolved || !hidden.includes(row.trade.ticker));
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
      if (studyEnabled && feeVerified && canStudy(t)) {
        try {
          const armed=[...parseExitStudies(localStorage.getItem(STUDIES),next),newExitStudy(t)];
          localStorage.setItem(STUDIES,JSON.stringify(armed)); setStudies(armed);
        } catch { setStudyStorageError(true); }
      }
    } catch { setMessage("Practice trade could not be saved. No order was sent."); }
  }
  return <section className="desk-card space-y-4" aria-label="Practice trades">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-semibold">Your practice trades</h3>
      <span className="forecast-research-badge">Pretend money only</span>
    </div>
    <p className="text-sm text-muted-foreground">Try one contract at the current asking price, including estimated costs. No order is sent. These entries stay in this browser. They don’t count toward Horizon’s model or market-favorite results.</p>
    <div className="rounded-lg border border-border p-3 text-sm space-y-1" role="group" aria-label="Automatic simulated exit study">
      <h4 className="font-semibold">Automatic simulated exits</h4>
      <p>New practice entries from {RISK_POLICY.minEntryPriceCents}¢ to {RISK_POLICY.maxEntryPriceCents}¢ with verified fees include a separate stop-loss, hard-stop, trailing-stop and take-profit study.</p>
      <p className="text-xs text-muted-foreground">Keep this Practice page open on the selected coin. The study pauses when quotes are stale, coverage is interrupted, or you leave the page. A bid is an estimate, not a guaranteed fill. The original hold-to-settlement result stays unchanged.</p>
      {studyStorageError && <p role="status">Exit study storage unavailable. Do not rely on automatic simulated exits.</p>}
    </div>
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
            const study=studies.find(row=>row.key===studyKey(t));
            const levels=study ? protectionMeta(t.price) : null;
            const bid=study ? studyBid(t,market,now,studyEnabled,feeVerified) : null;
            const trailing=study ? trailingStopCents(study.highWater,t.price) : null;
            return <li key={t.ticker} className="rounded-md border border-border p-3 text-sm">
              <p className="font-medium">{t.asset} · Practice {t.side}</p>
              <p>{label}</p>
              {study && levels && <div className="mt-2 rounded-md border border-border p-2 text-xs space-y-1" role="group" aria-label="Simulated exit comparison">
                <p className="font-medium">Separate exit study · {study.exit ? TRIGGERS[study.exit.trigger] : now>=t.end ? "Window ended; no observed exit" : studyStorageError || bid===null ? "Paused — waiting for fresh matching bid" : "Monitoring matching bid"}</p>
                {study.exit ? <><p>Observed bid {study.exit.bid}¢ · After estimated entry and exit costs: <strong>{study.exit.net>0?"+":""}{study.exit.net}¢ simulated</strong></p><p>Quote observed {central.format(study.exit.quoteAt)} · Exit fee {study.exit.fee}¢ · Allowance {study.exit.allowance}¢</p></>
                  : <><p>Stop {levels.stopLossCents}¢ · Hard stop {levels.hardStopCents}¢ · Profit target {levels.takeProfitCents}¢{trailing!==null&&` · Trailing stop ${trailing}¢`}</p>{bid!==null&&<p>Observed bid {bid}¢ · Normal stop confirmations {study.breaches}/{RISK_POLICY.confirmPolls}</p>}</>}
              </div>}
              {unresolved && <div className="mt-1 text-xs text-muted-foreground">
                <p>This is not a loss. Horizon will score it if matching evidence appears.</p>
                <button type="button" className="min-h-11 underline" onClick={() => setHidden(current => [...current, t.ticker])}>Hide for this session</button>
              </div>}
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
