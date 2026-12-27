import { classifyFeedHealth, hasAgreedPrices, MAX_FEED_DISAGREEMENT_PCT } from "./feed-health";
import type { SpotView } from "@/hooks/useSpotFeeds";
import { CRITICAL_FEED_MAX_AGE_SEC, MIN_LIVE_CLOSED_BARS, type ForecastResult, type LiveInput } from "./forecast";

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

/** Report the same usable lookback count presented to the engine, not candle chart length. */
export function closedLookbackNote(live: LiveInput | undefined): string | null {
  if (!live || live.bars.length >= MIN_LIVE_CLOSED_BARS) return null;
  return `Verified closed 1-minute candle lookback: ${live.bars.length}/${MIN_LIVE_CLOSED_BARS} usable (continuous, fresh history required)`;
}

/** Add only evidenced details, not a new gate or interpretation of the model. */
export function explainRecordedLiveReason(forecast: ForecastResult, spot: SpotView | undefined, live?: LiveInput): string {
  if (forecast.gate !== "feed" || !/spot feed|data quality low/i.test(forecast.reason)) return forecast.reason;
  const required = (["coinbase", "kraken"] as const).flatMap(venue => {
    const source = spot?.sources.find(row => row.source === venue);
    if (!source) return [names[venue] + " has no recorded event"];
    if (source.live) return [];
    const age = source.ageMs + (source.latencyMs ?? NaN);
    return [names[venue] + (Number.isFinite(age) && age >= 0 ? ` not fresh; event ${(age/1000).toFixed(1)}s old (limit ${CRITICAL_FEED_MAX_AGE_SEC}s)` : " not fresh; event age unavailable")];
  });
  const pct = spot?.spreadPct;
  if (pct != null && Number.isFinite(pct) && pct >= MAX_FEED_DISAGREEMENT_PCT && !hasAgreedPrices(pct))
    required.push("Venue spread " + pct.toFixed(3) + "% meets or exceeds the " + MAX_FEED_DISAGREEMENT_PCT + "% limit");
  else if (spot && !hasAgreedPrices(spot.spreadPct) && !required.length)
    required.push("Verified venue agreement unavailable");
  const lookback = closedLookbackNote(live);
  if (lookback) required.push(lookback);
  if (live && !required.length && live.median == null) required.push("Verified composite price unavailable");
  if (live && !required.length && live.feedsLive < 2) required.push(`${live.feedsLive}/2 minimum live price feeds`);
  return required.length ? forecast.reason + " — " + required.join("; ") : forecast.reason;
}

export function displayedQuoteAge(now:number, observedAt:number|null|undefined): string {
  if (observedAt == null || !Number.isFinite(observedAt) || observedAt <= 0 || !Number.isFinite(now) || now < observedAt) return "";
  return " (" + Math.floor((now-observedAt)/1000) + "s old)";
}

export function missingEdgeHint(kind:string, current:boolean, forecast:ForecastResult|undefined, spot?:SpotView, live?:LiveInput):string {
  if (kind === "commodity") return "Market data only";
  if (!current) return "No current verified quote";
  if (!forecast) return "Forecast unavailable";
  if (forecast.gate === "feed") return explainRecordedLiveReason(forecast, spot, live);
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
