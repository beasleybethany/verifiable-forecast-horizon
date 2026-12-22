import { classifyFeedHealth, hasAgreedPrices, MAX_FEED_DISAGREEMENT_PCT } from "./feed-health";
import type { SpotView } from "@/hooks/useSpotFeeds";
import type { ForecastResult } from "./forecast";

const venues = ["coinbase", "kraken", "bitstamp"] as const;
const names = { coinbase: "Coinbase", kraken: "Kraken", bitstamp: "Bitstamp (supplementary)" } as const;

/** A missing event is not proof of a disconnected socket. Reuse the snapshot's own live flags. */
export function venueNotes(spot: SpotView | undefined): string[] {
  return venues.flatMap(venue => {
    const source = spot?.sources.find(row => row.source === venue);
    return source?.live ? [] : [names[venue] + (source ? " not fresh" : " has no recorded event")];
  });
}

export function liveFeedSummary(spot: SpotView | undefined): string {
  const notes = venueNotes(spot);
  const pct = spot?.spreadPct;
  const spread = pct != null && Number.isFinite(pct) && pct >= 0 ? pct.toFixed(3) + "%" : "unavailable";
  return classifyFeedHealth(spot).label + " · " + (spot?.feedsLive ?? 0) + "/" + (spot?.feedsTotal ?? 3) + " live" +
    (notes.length ? " (" + notes.join("; ") + ")" : "") + " · spread " + spread;
}

/** Add only evidenced details, not a new gate or interpretation of the model. */
export function explainRecordedLiveReason(forecast: ForecastResult, spot: SpotView | undefined): string {
  if (forecast.gate !== "feed" || !/spot feed|data quality low/i.test(forecast.reason)) return forecast.reason;
  const required = venueNotes(spot).filter(note => !note.startsWith("Bitstamp"));
  const pct = spot?.spreadPct;
  if (pct != null && Number.isFinite(pct) && pct >= MAX_FEED_DISAGREEMENT_PCT && !hasAgreedPrices(pct))
    required.push("Venue spread " + pct.toFixed(3) + "% meets or exceeds the " + MAX_FEED_DISAGREEMENT_PCT + "% limit");
  return required.length ? forecast.reason + " — " + required.join("; ") : forecast.reason;
}

export function displayedQuoteAge(now:number, observedAt:number|null|undefined): string {
  if (observedAt == null || !Number.isFinite(observedAt) || observedAt <= 0 || !Number.isFinite(now) || now < observedAt) return "";
  return " (" + Math.floor((now-observedAt)/1000) + "s old)";
}

export function missingEdgeHint(kind:string, current:boolean, forecast:ForecastResult|undefined, spot?:SpotView):string {
  if (kind === "commodity") return "Market data only";
  if (!current) return "No current verified quote";
  if (!forecast) return "Forecast unavailable";
  if (forecast.gate === "feed") return explainRecordedLiveReason(forecast, spot);
  if (!forecast.modelValidated) return "Model not validated";
  return forecast.gate ? forecast.reason : "Edge inputs unavailable";
}

/** Estimate remaining provider cooldown from the exact response timestamp.
 * Expiry is not a new quote; the original cooldown status stays until a new snapshot. */
export function cooldownDetail(serverNow: number | undefined, remainingMs: number | undefined, now: number): string {
  if (remainingMs == null || !Number.isFinite(remainingMs) || remainingMs<=0) return "";
  if (serverNow == null || !Number.isFinite(serverNow) || !Number.isFinite(now) || now<serverNow) return "HTTP 429 reported · retry time unavailable";
  const remaining = remainingMs-(now-serverNow);
  return remaining>0 ? "HTTP 429 · retry window in "+Math.ceil(remaining/1000)+"s" : "HTTP 429 · retry window elapsed; awaiting a verified quote";
}
