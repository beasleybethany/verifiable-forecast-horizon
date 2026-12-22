import type { ReactNode } from "react";
import { ArrowRight, ChevronDown, Clock3 } from "lucide-react";
import { SITE_COPY } from "@/lib/desk/site-copy";
import { RoundProgress } from "./RoundProgress";
import { QuickUpDownBar } from "./QuickUpDownBar";
import { KalshiMarketReview } from "./KalshiMarketReview";
import { projectPaperDecision } from "./PaperDecisionSummary";
import { displayedQuoteAge } from "@/lib/desk/live-display-diagnostics";
import { quoteLabel, type QuoteStatus } from "./DataStatus";
import { fmtCentralTimestamp, fmtClock, fmtEt, fmtUsd } from "@/lib/desk/format";
import { displayProbability, probabilityLabel } from "@/lib/desk/observatory-display";
import { MAX_MARKET_QUOTE_AGE_MS, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";

export function currentContract(market: MarketView | undefined, now: number, status: QuoteStatus): market is MarketView {
  return status === "Fresh" && market?.mappingVerified === true &&
    (market.yesDirection === "UP" || market.yesDirection === "DOWN") &&
    (market.status === "open" || market.status === "active") &&
    Number.isFinite(now) && Number.isFinite(market.windowStart) && Number.isFinite(market.windowEnd) &&
    market.windowEnd - market.windowStart === 900_000 && market.windowStart <= now && now < market.windowEnd;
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

export function CurrentDecision({ asset, decimals, market, now, quoteStatus, cooldownNote, hasQuote, forecast, live, preview, blocker, marketOnly, evidence, sharedReason, onReturnLive, showReview = true, showQuickQuotes = false, spotPrice=null, onReviewQuote }: {
  asset: string; decimals: number; market: MarketView | undefined; now: number;
  quoteStatus: QuoteStatus; cooldownNote?: string; hasQuote: boolean; forecast: ForecastResult; live: boolean; preview: boolean;
  blocker: string; marketOnly: boolean; evidence: ReactNode; sharedReason?: string; onReturnLive?: () => void; showReview?: boolean; showQuickQuotes?:boolean; spotPrice?:number|null; onReviewQuote?:()=>void;
}) {
  const contract = currentContract(market, now, quoteStatus) ? market : null;
  const p = displayProbability(forecast.pYes, !!contract && !marketOnly && live && !preview);
  const d = projectPaperDecision({ forecast, market, now, live: !!contract && !marketOnly && live && !preview, blocker });
  const entry = p === null || !hasQuote ? null : d.entry;
  const reason = sharedReason ?? (marketOnly ? "Horizon doesn’t forecast this asset. It may appear in the separate market-favorite results."
    : quoteStatus === "Contract closed" && !preview ? "This contract has closed. Waiting for the next verified window."
    : !live || !contract || preview ? blocker
    : forecast.gate ? clearReason[forecast.gate] ?? d.why
    : p === null || !hasQuote ? "There isn’t enough verified data for a paper signal." : d.why);
  const quoteTime = market && Number.isFinite(market.fetchedAt) && market.fetchedAt > 0 && market.fetchedAt <= now ? market.fetchedAt : null;
  const quoteAge = quoteTime !== null ? now - quoteTime : null;
  const freshRemaining = contract && live && !preview && quoteAge !== null
    ? Math.max(0, 1 - quoteAge / MAX_MARKET_QUOTE_AGE_MS) : null;
  const quoteText = quoteLabel(quoteStatus, hasQuote) + (quoteStatus === "Stale" ? displayedQuoteAge(now, quoteTime) : quoteStatus === "Cooling down" && cooldownNote ? " · "+cooldownNote : "");
  const target = contract?.reference != null && contract.reference > 0 ? fmtUsd(contract.reference, decimals) : "—";
  return <section className="desk-card decision-home-card" aria-label="Current forecast">
    <div className="decision-home-top">
      <p className="decision-eyebrow">{asset} · Next 15 minutes</p>
      <div className="instrument-top-badges">
        {contract && <span className="instrument-clock desk-num" aria-label="Time left">{fmtClock(contract.windowEnd - now)} left</span>}
        <span className="forecast-research-badge">{SITE_COPY.brand.paperBadge}</span>
      </div>
    </div>
    <div className="decision-home-call" data-state={entry ? "qualified" : marketOnly ? "market" : "waiting"}>
      <h2>{marketOnly ? SITE_COPY.home.marketOnly : entry ? `${entry.direction === "UP" ? "Up" : "Down"} · simulate ${entry.side}` : SITE_COPY.home.waitTitle}</h2>
      <p>{reason}</p>
      {preview && onReturnLive && <p className="mt-2 text-sm">Preview settings are on. <button type="button" className="min-h-11 underline" onClick={onReturnLive}>{SITE_COPY.home.returnLive}</button></p>}
    </div>
    <dl className="decision-home-facts" aria-label="Current contract">
      <div><dt>{SITE_COPY.home.goal}</dt><dd>{target}</dd></div>
      <div><dt>{SITE_COPY.home.ends}</dt><dd>{contract ? fmtEt(contract.windowEnd) : "—"}</dd></div>
      <div><dt>{SITE_COPY.home.estimate}</dt><dd>{p === null ? "—" : `YES ${probabilityLabel(p)}`}</dd>
        {p !== null && <span className="decision-muted">NO {probabilityLabel(1 - p)}</span>}</div>
    </dl>
    {entry ? <div className="decision-cost">
      <strong>1 simulated contract · {fmtUsd(entry.allIn, 4).replace(/(\.\d{2})0+$/, "$1")} estimated total</strong>
      <p>Includes the observed ask, estimated fee, and price movement allowance. This card places no orders.</p>
    </div> : <p className="decision-note">{marketOnly ? "Quotes are separate from the benchmark." : p === null ? SITE_COPY.home.noEstimate : forecast.modelValidated ? "An estimate alone isn’t a signal." : SITE_COPY.home.earlyEstimate}</p>}
    {freshRemaining !== null && <div className="instrument-freshness" aria-hidden="true"><i style={{ width: `${freshRemaining * 100}%` }} /></div>}
    <p className="decision-quote" data-quote={quoteStatus}><Clock3 size={14} aria-hidden="true" /><span>Kalshi quote: <strong>{quoteText}</strong>{quoteTime !== null && <> · {fmtCentralTimestamp(quoteTime)}{quoteStatus === "Fresh" && quoteAge !== null && ` · ${(quoteAge / 1000).toFixed(1)}s old`}</>}</span></p>
    {showQuickQuotes&&!marketOnly&&!preview&&<RoundProgress contract={contract} now={now}/> }
    {showQuickQuotes&&!marketOnly&&!preview&&onReviewQuote&&<QuickUpDownBar key={asset} asset={asset} market={market} now={now} quoteStatus={quoteStatus} cooldownNote={cooldownNote} spotPrice={spotPrice} onReview={onReviewQuote}/>}
    <div className="decision-home-actions">
      <details className="forecast-summary-evidence">
        <summary><ChevronDown size={16} aria-hidden="true" /> {marketOnly ? SITE_COPY.home.marketDetails : entry ? SITE_COPY.home.whySignal : SITE_COPY.home.whyWait}</summary>
        <div className="decision-expanded">
          <dl className="forecast-summary-health">
            <div><dt>Round ID</dt><dd className="break-all">{contract?.ticker ?? "Unavailable"}</dd></div>
            <div><dt>Official price tracker</dt><dd>{contract?.settlementIndex ?? "Unavailable"}</dd></div>
            {contract && <div><dt>Contract direction</dt><dd>YES = {contract.yesDirection === "UP" ? "Up" : "Down"} · NO = {contract.yesDirection === "UP" ? "Down" : "Up"}</dd></div>}
            {!marketOnly && <div><dt>Model</dt><dd>{forecast.modelValidated ? "Validated" : "Not validated"} · {forecast.modelVersion}</dd></div>}
          </dl>
          {!marketOnly && <p>Horizon considers a practice entry only with 3:00–5:30 left and when all safety checks pass.</p>}
          {entry && <p>Ask {fmtUsd(entry.ask, 4)} + fee estimate {fmtUsd(entry.fee)} + price movement allowance {fmtUsd(entry.slippage)}.</p>}
          {evidence}
        </div>
      </details>
      <a href="/desk/track-record" className="decision-result-link">{SITE_COPY.home.seeResults} <ArrowRight size={16} aria-hidden="true" /></a>
    </div>
    {showReview && !marketOnly && !preview && <KalshiMarketReview contract={contract} now={now} />}
  </section>;
}
