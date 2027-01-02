export type FeedHealth = "healthy" | "degraded" | "unavailable";

export interface FeedHealthInput {
  healthy: boolean;
  feedsLive: number;
  feedsTotal: number;
}

const UNAVAILABLE = { status: "unavailable", label: "Unavailable" } as const;

/** Display status is deliberately stricter than the model's minimum usable-feed gate. */
export function classifyFeedHealth(spot: FeedHealthInput | null | undefined): { status: FeedHealth; label: string } {
  if (
    !spot ||
    !Number.isSafeInteger(spot.feedsLive) ||
    !Number.isSafeInteger(spot.feedsTotal) ||
    spot.feedsLive < 0 ||
    spot.feedsTotal <= 0 ||
    spot.feedsLive > spot.feedsTotal ||
    spot.feedsLive === 0
  ) {
    return UNAVAILABLE;
  }
  if (spot.healthy && spot.feedsLive === spot.feedsTotal) {
    return { status: "healthy", label: "Healthy" };
  }
  return { status: "degraded", label: "Degraded" };
}

/** A recent socket receipt is not proof of a recent exchange event. */
export function isFreshCriticalFeed(
  feed: { ageMs: number; latencyMs: number | null },
  maxAgeMs = 4_000,
  maxLatencyMs = 4_000,
): boolean {
  return Number.isFinite(feed.ageMs) &&
    feed.ageMs >= 0 &&
    feed.ageMs <= maxAgeMs &&
    feed.latencyMs !== null &&
    Number.isFinite(feed.latencyMs) &&
    feed.latencyMs >= 0 &&
    feed.latencyMs <= maxLatencyMs;
}

// Receipt freshness and transport latency are independent; their sum is the
// actual event age. A freshly received replay must never become live evidence.
export function isFreshExchangeEvent(feed: { ageMs: number; latencyMs: number | null }, maxAgeMs = 4_000): boolean {
  return isFreshCriticalFeed(feed, maxAgeMs, maxAgeMs) &&
    feed.latencyMs !== null && feed.ageMs + feed.latencyMs <= maxAgeMs;
}

export const MAX_FEED_DISAGREEMENT_PCT = 0.15;
export function hasAgreedPrices(spreadPct: number | null): boolean {
  return spreadPct !== null && Number.isFinite(spreadPct) && spreadPct >= 0 && spreadPct < MAX_FEED_DISAGREEMENT_PCT;
}

export const RECORDED_EVENT_MAX_AGE_MS = 4_000;
const RESPONSE_FAILURE_CODES = ["HTTP_ERROR", "TIMEOUT", "ABORTED", "INVALID_PRICE", "NO_RECENT_TRADES", "RESPONSE_UNAVAILABLE"] as const;
type RecordedResponseFailureCode = (typeof RESPONSE_FAILURE_CODES)[number];
export type RecordedFeedFault = {
  venue: "coinbase" | "kraken" | "bitstamp";
  required: boolean;
  code: "FEED_RESPONSE_UNAVAILABLE" | "FEED_TIMESTAMP_INVALID" | "FEED_STALE" | "FEED_LATENCY";
  ageMs?: number;
  ageAtReceiptMs?: number;
  latencyMs?: number;
  responseFailureCode?: RecordedResponseFailureCode;
  httpStatus?: number;
};

// Only expose validated constants/numbers. Even a legacy or tampered record
// cannot send arbitrary provider payloads, messages or JSON keys to the browser.
function recordedFailureDetails(responseFailures: unknown, venue: string): Pick<RecordedFeedFault, "responseFailureCode" | "httpStatus" | "latencyMs"> {
  if (!responseFailures || typeof responseFailures !== "object" || Array.isArray(responseFailures) || !Object.hasOwn(responseFailures, venue)) return {};
  const raw = (responseFailures as Record<string, unknown>)[venue];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const { code, status, latencyMs } = raw as Record<string, unknown>;
  if (!RESPONSE_FAILURE_CODES.some(value => value === code)) return {};
  return {
    responseFailureCode: code as RecordedResponseFailureCode,
    ...(typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599 ? { httpStatus: status } : {}),
    ...(typeof latencyMs === "number" && Number.isSafeInteger(latencyMs) && latencyMs >= 0 ? { latencyMs } : {}),
  };
}

/** Diagnostic only. Use the recorded completion time, not today's time. */
export function recordedSpotFaults(sources: unknown, observedAt: number, responseFailures?: unknown): RecordedFeedFault[] {
  if (!Array.isArray(sources) || !Number.isFinite(observedAt)) return [];
  const venues = ["coinbase", "kraken", "bitstamp"] as const;
  const rows = sources.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r));
  if (sources.length && !rows.some(r=>venues.some(v=>v===r["source"]))) return [];
  const faults: RecordedFeedFault[] = [];
  for (const venue of venues) {
    const required = venue !== "bitstamp";
    const matches = rows.filter(r=>r["source"]===venue);
    const r = matches.length===1 ? matches[0] : undefined;
    if (!r || typeof r["price"] !== "number" || !Number.isFinite(r["price"]) || r["price"]<=0) {
      faults.push({venue,required,code:"FEED_RESPONSE_UNAVAILABLE",...recordedFailureDetails(responseFailures,venue)}); continue;
    }
    const event = r["eventAt"], received = r["receivedAt"], latency = r["latencyMs"];
    if (typeof event !== "number" || typeof received !== "number" || typeof latency !== "number" ||
        ![event,received,latency].every(Number.isFinite) || latency<0 || event>received || received>observedAt) {
      faults.push({venue,required,code:"FEED_TIMESTAMP_INVALID"}); continue;
    }
    const ageMs = observedAt-event;
    if (ageMs>RECORDED_EVENT_MAX_AGE_MS && Number.isSafeInteger(Math.round(ageMs))) faults.push({venue,required,code:"FEED_STALE",ageMs:Math.round(ageMs),ageAtReceiptMs:Math.round(received-event)});
    if (latency>RECORDED_EVENT_MAX_AGE_MS && Number.isSafeInteger(Math.round(latency))) faults.push({venue,required,code:"FEED_LATENCY",latencyMs:Math.round(latency)});
  }
  return faults;
}

export function recordedFeedFaultLabel(fault: RecordedFeedFault): string {
  const venue = fault.venue==="coinbase" ? "Coinbase" : fault.venue==="kraken" ? "Kraken" : "Bitstamp (supplementary)";
  switch (fault.code) {
    case "FEED_STALE": {
      const capture = venue + ": last trade " + ((fault.ageMs??0)/1000).toFixed(3) + "s old at capture (limit 4s)";
      const receipt = fault.ageAtReceiptMs;
      return Number.isFinite(receipt) && receipt! >= 0 && receipt! <= (fault.ageMs ?? -1)
        ? capture + (receipt! > RECORDED_EVENT_MAX_AGE_MS
          ? "; already old when received."
          : "; became too old before capture.")
        : capture;
    }
    case "FEED_LATENCY": return venue + ": response latency " + ((fault.latencyMs??0)/1000).toFixed(3) + "s (limit 4s)";
    case "FEED_TIMESTAMP_INVALID": return venue + ": event or receipt timestamp could not be verified";
    case "FEED_RESPONSE_UNAVAILABLE": return venue + ": no usable response recorded; " + (fault.responseFailureCode
      ? fault.responseFailureCode + (fault.httpStatus !== undefined ? ` (HTTP ${fault.httpStatus})` : "") +
        (fault.latencyMs !== undefined ? `; response attempt ${fault.latencyMs}ms` : "") +
        (fault.responseFailureCode === "NO_RECENT_TRADES" ? "; no recent trades returned" : "")
      : "cause unknown");
  }
}
