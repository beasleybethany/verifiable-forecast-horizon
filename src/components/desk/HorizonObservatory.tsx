import type { ReactNode } from "react";
import { quoteLabel, type QuoteStatus } from "./DataStatus";
import type { FeedHealthInput } from "@/lib/desk/feed-health";
import { classifyFeedHealth } from "@/lib/desk/feed-health";
import type { ForecastResult } from "@/lib/desk/forecast";
import { fmtEt, fmtTarget } from "@/lib/desk/format";
import { displayProbability, probabilityLabel } from "@/lib/desk/observatory-display";
import type { MarketView } from "@/lib/desk/types";

const noSignalExplanation: Partial<Record<NonNullable<ForecastResult["gate"]>, string>> = {
  validation: "This model hasn’t passed the required accuracy checks.",
  window: "It’s outside Horizon’s allowed window for a signal.",
  edge: "The estimated advantage is too small after costs.",
  anomaly: "A data problem is blocking signals.",
  drift: "The model’s recent behavior changed enough to pause signals.",
  accuracy: "Recent results triggered an accuracy pause.",
};

export function HorizonObservatory({ asset, decimals, market, now, spot, quoteStatus, hasQuotedPrice, forecast, current, preview, blocker, marketOnly = false, dataStatus }: {
  asset: string;
  decimals: number;
  market: Pick<MarketView, "ticker" | "reference" | "targetReference" | "windowEnd" | "mappingVerified" | "yesDirection" | "settlementIndex" | "status"> | undefined;
  now: number;
  spot?: FeedHealthInput | undefined;
  quoteStatus: QuoteStatus;
  hasQuotedPrice: boolean;
  forecast: ForecastResult;
  current: boolean;
  preview: boolean;
  blocker: string;
  marketOnly?: boolean;
  dataStatus?: ReactNode;
}) {
  const verifiedContract = market?.mappingVerified === true && market.yesDirection !== null && (market.status === "active" || market.status === "open") &&
    Number.isFinite(now) && Number.isFinite(new Date(market.windowEnd).getTime()) &&
    market.windowEnd > now && quoteStatus === "Fresh";
  const p = displayProbability(forecast.pYes, !marketOnly && current && !preview && verifiedContract);
  const qualified = p !== null && hasQuotedPrice && forecast.modelValidated &&
    (forecast.signal === "ENTER YES" || forecast.signal === "ENTER NO");
  const yes = forecast.signal === "ENTER YES";
  const direction = market && (yes ? market.yesDirection : market.yesDirection === "UP" ? "DOWN" : "UP");
  const heading = marketOnly ? "Market data only" : qualified ? `Paper signal: ${yes ? "YES" : "NO"} (${direction === "UP" ? "up" : "down"})` : "No signal";
  const reason = marketOnly ? "Horizon’s model does not forecast this asset. Market-favorite simulations are tracked separately in Results." : p === null ? blocker : (!qualified && forecast.gate ? noSignalExplanation[forecast.gate] ?? forecast.reason : forecast.reason);
  const spotHealth = classifyFeedHealth(spot);

  return (
    <section className="desk-card forecast-summary" aria-label="Current forecast">
      <div className="forecast-summary-top">
        <p className="desk-label">{asset} forecast</p>
        <span className="forecast-research-badge">Paper only</span>
      </div>
      <div className="forecast-summary-decision" data-qualified={qualified ? "true" : "false"}>
        <h2>{heading}</h2>
        <p>{reason}</p>
      </div>
      <dl className="forecast-summary-grid" aria-label="Current contract">
        <div><dt>Target price</dt><dd>{verifiedContract && market.reference !== null && Number.isFinite(market.reference) ? fmtTarget(market.reference, decimals, market.targetReference) : "Unavailable"}</dd></div>
        <div><dt>Closes (Central)</dt><dd>{verifiedContract ? fmtEt(market.windowEnd) : "Unavailable"}</dd></div>
      </dl>
      <div className="forecast-summary-estimate">
        <h3>Model estimate</h3>
        {marketOnly ? <p>Not supported for this asset.</p> : p === null ? <p>Unavailable. That does not mean 50/50.</p> :
          <>
            <dl className="forecast-summary-grid" aria-label="Estimated outcome probabilities">
              <div><dt>YES</dt><dd>{probabilityLabel(p)}</dd></div>
              <div><dt>NO</dt><dd>{probabilityLabel(1 - p)}</dd></div>
            </dl>
            <p>{forecast.modelValidated ? "An estimate is not a signal." : "Unvalidated estimate. Not a signal."}</p>
          </>}
      </div>
      {dataStatus ?? <dl className="forecast-summary-health" aria-label="Data status">
        <div><dt>Kalshi contract quote</dt><dd>{quoteLabel(quoteStatus, hasQuotedPrice)}</dd></div>
        <div><dt>Exchange price feeds</dt><dd>{spotHealth.label}</dd></div>
      </dl>}
      {!marketOnly && <p className="text-xs text-muted-foreground">Model validation: {forecast.modelValidated ? "Validated" : "Not validated"}</p>}
      <details className="forecast-summary-evidence">
        <summary>Evidence and contract details</summary>
        <dl className="forecast-summary-health">
          <div><dt>Contract</dt><dd className="break-all">{verifiedContract ? market.ticker : "Unavailable"}</dd></div>
          <div><dt>Settlement index</dt><dd>{verifiedContract ? market.settlementIndex : "Unavailable"}</dd></div>
          <div><dt>Model version</dt><dd>{forecast.modelVersion}</dd></div>
        </dl>
        {p !== null && reason !== forecast.reason && <p>Decision detail: {forecast.reason}</p>}
        <p>Exchange prices are separate from Kalshi quotes and the official settlement index.</p>
      </details>
    </section>
  );
}
