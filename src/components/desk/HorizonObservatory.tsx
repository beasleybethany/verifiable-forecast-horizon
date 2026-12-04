import type { ForecastResult } from "@/lib/desk/forecast";
import { displayProbability, probabilityLabel } from "@/lib/desk/observatory-display";

export function HorizonObservatory({ asset, ticker, forecast, current, preview }: {
  asset: string;
  ticker: string | undefined;
  forecast: ForecastResult;
  current: boolean;
  preview: boolean;
}) {
  const p = displayProbability(forecast.pYes, current);
  const no = p === null ? null : 1 - p;
  return (
    <section className="horizon-hero" aria-labelledby="horizon-heading">
      <div className="horizon-hero-copy">
        <div className="horizon-eyebrow"><span className="horizon-orbit" aria-hidden="true" /> HORIZON / RESEARCH OBSERVATORY</div>
        <h2 id="horizon-heading">See the evidence.<br />Understand the forecast.</h2>
        <p>Explore settlement estimates, market context and the verified research record. Probability is not profitability.</p>
        <div className="horizon-instrument">
          <div><span>Selected market</span><strong>{asset}</strong></div>
          <div><span>Contract</span><strong className="break-all">{ticker ?? "Unavailable"}</strong></div>
        </div>
        <div className="horizon-state" data-evidence={!current ? "unavailable" : preview ? "preview" : forecast.modelValidated ? "validated" : "unvalidated"}>
          <span className="horizon-state-dot" aria-hidden="true" />
          <div><strong>{!current ? "Evidence unavailable or stale" : preview ? "Research preview" : forecast.modelValidated ? "Validated model status" : "Unvalidated research estimate"}</strong>
          <p>{!current ? "No current probability displayed." : "Read the decision and data-quality explanation below. No real orders."}</p></div>
        </div>
      </div>
      <div className="horizon-probability">
        <div className="horizon-eyebrow">Estimated settlement probability</div>
        <div className="horizon-dial">
          <svg viewBox="0 0 240 240" role="img" aria-label={p === null ? "Probability unavailable" : `YES ${probabilityLabel(p)}, NO ${probabilityLabel(no)}. ${forecast.modelValidated ? "Model marked validated" : "Unvalidated research estimate"}.`}>
            <circle cx="120" cy="120" r="101" fill="none" stroke="currentColor" strokeOpacity=".08" strokeDasharray="1 7" strokeWidth="8"/>
            <circle cx="120" cy="120" r="84" fill="none" stroke="var(--horizon-no)" strokeOpacity={p === null ? ".15" : ".85"} strokeWidth="18"/>
            {p !== null && <circle cx="120" cy="120" r="84" fill="none" stroke="var(--horizon-yes)" strokeWidth="18" strokeLinecap="butt" pathLength="100" strokeDasharray={`${p * 100} ${100 - p * 100}`} transform="rotate(-90 120 120)" />}
            <circle cx="120" cy="120" r="65" fill="none" stroke="currentColor" strokeOpacity=".08" />
          </svg>
          <div className="horizon-dial-text"><span>YES estimate</span><strong>{probabilityLabel(p)}</strong><small>{p === null ? "Unavailable" : forecast.modelValidated ? "Model estimate" : "Not validated"}</small></div>
        </div>
        <div className="horizon-probability-key">
          <div><span className="horizon-legend horizon-yes" /> YES <strong>{probabilityLabel(p)}</strong></div>
          <div><span className="horizon-legend horizon-no" /> NO <strong>{probabilityLabel(no)}</strong></div>
        </div>
        <p>Outcome estimates are uncertain. No signal is a valid research result.</p>
      </div>
    </section>
  );
}
