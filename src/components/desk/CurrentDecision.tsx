import type { ReactNode } from "react";
import { ArrowRight, ChevronDown, Clock3 } from "lucide-react";
import { KalshiMarketReview } from "./KalshiMarketReview";
import { projectPaperDecision } from "./PaperDecisionSummary";
import { displayedQuoteAge } from "@/lib/desk/live-display-diagnostics";
import { quoteLabel, type QuoteStatus } from "./DataStatus";
import { fmtCentralTimestamp, fmtClock, fmtEt, fmtUsd } from "@/lib/desk/format";
import { displayProbability, probabilityLabel } from "@/lib/desk/observatory-display";
import { DEFAULT_CONFIG, MAX_MARKET_QUOTE_AGE_MS, hasFreshMarketQuote, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";

export function currentContract(market: MarketView | undefined, now: number, status: QuoteStatus): market is MarketView {
  return status === "Fresh" && market?.mappingVerified === true && hasFreshMarketQuote(market.fetchedAt, now) &&
    (market.yesDirection === "UP" || market.yesDirection === "DOWN") &&
    (market.status === "open" || market.status === "active") &&
    Number.isFinite(now) && Number.isFinite(market.windowStart) && Number.isFinite(market.windowEnd) &&
    market.windowEnd - market.windowStart === 900_000 && market.windowStart <= now && now < market.windowEnd;
}

/** Round identity/target are retained as last-observed metadata, never as
 * a substitute for a current market quote or proof the market is still open. */
export function lastVerifiedRound(market: MarketView | undefined, now: number, status: QuoteStatus): market is MarketView {
  return (status === "Stale" || status === "Cooling down") && market?.mappingVerified === true &&
    /^[a-f0-9]{64}$/i.test(market.rulesSha256 ?? "") &&
    (market.yesDirection === "UP" || market.yesDirection === "DOWN") &&
    (market.status === "open" || market.status === "active") &&
    [now,market.windowStart,market.windowEnd,market.fetchedAt,market.reference].every(Number.isFinite) &&
    market.reference! > 0 && market.windowEnd - market.windowStart === 900_000 &&
    market.windowStart <= market.fetchedAt && market.fetchedAt <= now && now < market.windowEnd;
}

const clearReason: Partial<Record<NonNullable<ForecastResult["gate"]>, string>> = {
  validation: "Horizon’s model hasn’t passed the required accuracy checks.",
  window: "It’s outside the paper-entry window.",
  edge: "The estimated edge is too small after costs.",
  anomaly: "A data check blocked this signal.",
  drift: "A change in the model’s recent behavior paused signals.",
  accuracy: "Recent results triggered an accuracy pause.",
  quotes: "A usable quote or verified fee is missing.",
};

export function CurrentDecision({ asset, decimals, market, lastObservedMarket, now, quoteStatus, cooldownNote, hasQuote, forecast, live, preview, blocker, marketOnly, evidence, sharedReason, onReturnLive, showReview = true }: {
  asset: string; decimals: number; market: MarketView | undefined; lastObservedMarket?: MarketView | undefined; now: number;
  quoteStatus: QuoteStatus; cooldownNote?: string; hasQuote: boolean; forecast: ForecastResult; live: boolean; preview: boolean;
  blocker: string; marketOnly: boolean; evidence: ReactNode; sharedReason?: string; onReturnLive?: () => void; showReview?: boolean;
}) {
  const contract = currentContract(market, now, quoteStatus) ? market : null;
  const candidate = market ?? lastObservedMarket;
  const round = contract ?? (lastVerifiedRound(candidate, now, quoteStatus) ? candidate : null);
  const savedRound = !!round && !contract;
  const p = displayProbability(forecast.pYes, !!contract && !marketOnly && live && !preview);
  const d = projectPaperDecision({ forecast, market, now, live: !!contract && !marketOnly && live && !preview, blocker });
  const entry = p === null || !hasQuote ? null : d.entry;
  // Probability direction is research, distinct from the cost-aware paper-entry side.
  const pUp = p !== null && contract ? (contract.yesDirection === "UP" ? p : 1 - p) : null;
  const even = pUp !== null && probabilityLabel(pUp) === "50.0%";
  const earlyDirection = pUp === null || even ? null : pUp > .5 ? "UP" : "DOWN";
  const earlySide = earlyDirection && contract ? (earlyDirection === contract.yesDirection ? "YES" : "NO") : null;
  const remaining = contract ? (contract.windowEnd - now) / 1000 : null;
  const entryOpensAt = contract ? contract.windowEnd - DEFAULT_CONFIG.targetMaxSec * 1000 : null;
  const reason = marketOnly ? "Horizon doesn’t forecast this asset. It may appear in the separate market-favorite results."
    : sharedReason ?? (quoteStatus === "Contract closed" && !preview ? "This contract has closed. Waiting for the next verified window."
    : !live || !contract || preview ? blocker
    : forecast.gate ? clearReason[forecast.gate] ?? d.why
    : p === null || !hasQuote ? "There isn’t enough verified data for a paper signal." : d.why);
  const quoteSource = market ?? round;
  const quoteTime = quoteSource && Number.isFinite(quoteSource.fetchedAt) && quoteSource.fetchedAt > 0 && quoteSource.fetchedAt <= now ? quoteSource.fetchedAt : null;
  const quoteAge = quoteTime !== null ? now - quoteTime : null;
  const freshRemaining = contract && live && !preview && quoteAge !== null
    ? Math.max(0, 1 - quoteAge / MAX_MARKET_QUOTE_AGE_MS) : null;
  const quoteText = quoteLabel(quoteStatus, hasQuote) + (quoteStatus === "Stale" ? displayedQuoteAge(now, quoteTime) : quoteStatus === "Cooling down" && cooldownNote ? " · "+cooldownNote : "");
  const target = round?.reference != null && round.reference > 0 ? fmtUsd(round.reference, decimals) : "—";
  const canShowPrices = !!contract && hasQuote &&
    [contract.yesAsk,contract.noAsk].every(v=>typeof v==="number"&&Number.isFinite(v)&&v>0&&v<1) &&
    contract.yesAsk!+contract.noAsk!>=1-1e-9;
  const inlineQuote = quoteStatus === "Fresh" && !contract ? "Quote unverified"
    : quoteStatus === "Fresh" && !canShowPrices ? "Quote unavailable"
    : `Quote ${quoteStatus.toLowerCase()}`;
  const priceBadge = (label = inlineQuote) => <span data-price-freshness
    className="inline-block max-w-full break-words rounded border border-border px-1 py-0.5 text-xs font-medium leading-tight text-muted-foreground whitespace-normal">{label}</span>;
  return <section className="desk-card decision-home-card" aria-label="Current forecast">
    <div className="decision-home-top">
      <p className="decision-eyebrow">{asset} · 15-minute forecast</p>
      <div className="instrument-top-badges">
        {round && <span className="instrument-clock desk-num" role="timer" aria-live="off" aria-label={savedRound ? "Time until scheduled close" : "Time left"}>{fmtClock(round.windowEnd - now)} {savedRound ? "to scheduled close" : "left"}</span>}
        <span className="forecast-research-badge">Paper only</span>
      </div>
    </div>
    <div className="decision-home-call" data-state={entry ? "qualified" : marketOnly ? "market" : "waiting"}>
      <h2>{marketOnly ? "Market data only" : entry ? `${entry.direction === "UP" ? "Up" : "Down"} · simulate ${entry.side}` : "No signal"}</h2>
      {!marketOnly && !entry && <p className="font-semibold">WAIT · No paper entry</p>}
      <p>{reason}</p>
      {!marketOnly && !entry && !forecast.modelValidated && !preview && <p className="mt-2 font-semibold text-wa">Model not validated. An UP or DOWN guess below is not a trade signal, even during the paper-entry window.</p>}
      {preview && onReturnLive && <p className="mt-2 text-sm">Preview settings are on. <button type="button" className="min-h-11 underline" onClick={onReturnLive}>Return to live inputs</button></p>}
    </div>
    {savedRound && <p className="text-xs text-wa">Last verified round details only. Open status and prices are not current.</p>}
    <p className="decision-quote" data-quote={quoteStatus}><Clock3 size={14} aria-hidden="true" /><span>Kalshi quote: <strong>{quoteText}</strong>{quoteTime !== null && <> · {fmtCentralTimestamp(quoteTime)}{quoteStatus === "Fresh" && quoteAge !== null && ` · ${(quoteAge / 1000).toFixed(1)}s old`}</>}</span></p>
    <dl className="decision-home-facts" aria-label={savedRound ? "Last verified round" : "Current contract"}>
      <div><dt>{savedRound ? "Last verified target" : "Target"}</dt><dd data-price-field="target" className="flex min-w-0 flex-wrap items-baseline gap-1"><span>{target}</span>{priceBadge()}</dd></div>
      <div><dt>{savedRound ? "Scheduled close (Central)" : "Closes (Central)"}</dt><dd>{round ? fmtEt(round.windowEnd) : "—"}</dd></div>
      <div><dt>{forecast.modelValidated ? "Model probability" : "Research probability"}</dt><dd data-price-field="odds" className="flex min-w-0 flex-wrap items-baseline gap-1"><span>{p === null ? "—" : `YES ${probabilityLabel(p)}`}</span>{priceBadge(p === null ? "Estimate unavailable" : inlineQuote)}</dd>
        {p !== null && <span className="decision-muted">NO {probabilityLabel(1 - p)}</span>}</div>
    </dl>
    {!marketOnly && !preview && <div className="rounded-lg border border-border p-2.5 text-sm" role="group" aria-label="Estimated window outcome">
      <p className="desk-label">Estimated finish vs target</p>
      {!forecast.modelValidated && <p className="mt-1 text-xs font-semibold text-wa">Research guess only</p>}
      <p className="mt-1 font-semibold">{pUp === null ? "Direction unavailable" : even ? "No clear direction · 50.0% UP" : `${earlyDirection} (${earlySide}) · ${probabilityLabel(Math.max(pUp, 1 - pUp))} estimated`}</p>
      <p className="mt-1 text-xs text-muted-foreground">{pUp === null ? "Waiting for fresh, verified inputs to estimate the final settlement." : forecast.modelValidated ? "Settlement probability, not a cost-adjusted paper entry." : "Unvalidated settlement estimate; not a qualified signal. The percentage is a model guess, not a measured win rate."}</p>
      {contract?.settlementAvgSec === 60 && <p className="mt-1 text-xs text-muted-foreground">UP or DOWN refers to the official final 60-second index average versus the target, not the latest exchange price. The guess can change before closing.</p>}
      {!entry && remaining !== null && entryOpensAt !== null && <p className="mt-1 text-xs">{remaining > DEFAULT_CONFIG.targetMaxSec
        ? `Paper-entry checks open at ${fmtCentralTimestamp(entryOpensAt)} (in ${fmtClock(Math.ceil((entryOpensAt - now) / 1000) * 1000)}). All checks must still pass.`
        : remaining < DEFAULT_CONFIG.targetMinSec ? "Paper-entry window has ended for this round." : "Paper-entry window open; all checks must still pass."}</p>}
    </div>}
    {!marketOnly && !preview && <section aria-label="Current contract prices" className="space-y-1">
      <p className="desk-label">Current asking prices · before fees</p>
      {contract && canShowPrices
        ? <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-up/40 bg-up/5 p-2.5"><p className="text-xs font-semibold text-up">▲ UP ({contract.yesDirection==="UP"?"YES":"NO"})</p><p data-price-field="up" className="flex min-w-0 flex-wrap items-baseline gap-1"><span className="desk-num text-xl font-semibold">{fmtUsd(contract.yesDirection==="UP"?contract.yesAsk:contract.noAsk,4)}</span>{priceBadge()}</p></div>
          <div className="rounded-lg border border-dn/40 bg-dn/5 p-2.5"><p className="text-xs font-semibold text-dn">▼ DOWN ({contract.yesDirection==="DOWN"?"YES":"NO"})</p><p data-price-field="down" className="flex min-w-0 flex-wrap items-baseline gap-1"><span className="desk-num text-xl font-semibold">{fmtUsd(contract.yesDirection==="DOWN"?contract.yesAsk:contract.noAsk,4)}</span>{priceBadge()}</p></div>
        </div>
        : <p data-price-field="unavailable" className="flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground"><span>Waiting for a fresh, verified two-sided quote. Old prices are not current prices.</span>{priceBadge()}</p>}
      <p className="text-xs text-muted-foreground">Price snapshots, not a recommendation or guaranteed fill.</p>
    </section>}
    {entry ? <div className="decision-cost">
      <strong>1 simulated contract · {fmtUsd(entry.allIn, 4).replace(/(\.\d{2})0+$/, "$1")} estimated total</strong>
      <p>Includes the observed ask, estimated fee, and price movement allowance. This card places no orders.</p>
    </div> : <p className="decision-note">{marketOnly ? "Quotes are separate from the benchmark." : p === null ? "No estimate doesn’t mean 50/50." : forecast.modelValidated ? "An estimate alone isn’t a signal." : "Unvalidated estimate, not a signal."}</p>}
    {freshRemaining !== null && <div className="instrument-freshness" aria-hidden="true"><i style={{ width: `${freshRemaining * 100}%` }} /></div>}
    <div className="decision-home-actions">
      <details className="forecast-summary-evidence">
        <summary><ChevronDown size={16} aria-hidden="true" /> {marketOnly ? "Market details" : entry ? "Why this signal?" : "Why no signal?"}</summary>
        <div className="decision-expanded">
          <dl className="forecast-summary-health">
            <div><dt>{savedRound ? "Last verified contract" : "Contract"}</dt><dd className="break-all">{round?.ticker ?? "Unavailable"}</dd></div>
            <div><dt>Settlement index</dt><dd>{round?.settlementIndex ?? "Unavailable"}</dd></div>
            {round && <div><dt>Contract direction</dt><dd>YES = {round.yesDirection === "UP" ? "Up" : "Down"} · NO = {round.yesDirection === "UP" ? "Down" : "Up"}</dd></div>}
            {!marketOnly && <div><dt>Model</dt><dd>{forecast.modelValidated ? "Validated" : "Not validated"} · {forecast.modelVersion}</dd></div>}
          </dl>
          {!marketOnly && <p>Horizon considers a paper entry only with 3:00–5:30 left and when all checks pass.</p>}
          {entry && <p>Ask {fmtUsd(entry.ask, 4)} + fee estimate {fmtUsd(entry.fee)} + price movement allowance {fmtUsd(entry.slippage)}.</p>}
          {evidence}
        </div>
      </details>
      <a href="/desk/track-record" className="decision-result-link">See Results <ArrowRight size={16} aria-hidden="true" /></a>
    </div>
    {showReview && !marketOnly && !preview && <KalshiMarketReview contract={contract} now={now} />}
  </section>;
}
