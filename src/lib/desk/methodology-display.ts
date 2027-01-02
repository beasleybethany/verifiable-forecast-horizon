import { DEFAULT_CONFIG, CRITICAL_FEED_MAX_AGE_SEC, MAX_MARKET_QUOTE_AGE_MS, LIVE_ACCURACY } from "./forecast";
import { MAX_FEED_DISAGREEMENT_PCT } from "./feed-health";
import { MODEL_CONFIG } from "./model";

// Documentation metadata is deliberately separate from the model version.
// Update when the explanation or displayed gate set changes; no execution effect.
export const METHODOLOGY_REVISION = {
  version: "1.1",
  reviewed: "January 2, 2027 (Central)",
  changes: "Adds a source-linked BTC settlement and market-mechanics education guide; existing research threshold and evidence distinctions remain unchanged.",
} as const;

function minutesSeconds(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function methodologyGateRows() {
  return [
    { label: "Paper-entry window", value: `${minutesSeconds(DEFAULT_CONFIG.targetMinSec)}–${minutesSeconds(DEFAULT_CONFIG.targetMaxSec)} remaining, inclusive` },
    { label: "Minimum net edge", value: `${(DEFAULT_CONFIG.minEdge * 100).toFixed(1)} percentage points` },
    { label: "Kalshi quote age", value: `At most ${MAX_MARKET_QUOTE_AGE_MS / 1000}s` },
    { label: "Required exchange-event age", value: `At most ${CRITICAL_FEED_MAX_AGE_SEC}s (Coinbase and Kraken)` },
    { label: "Venue price disagreement", value: `Below ${MAX_FEED_DISAGREEMENT_PCT}%` },
    { label: "Walk-forward history minimum", value: `${MODEL_CONFIG.minSamples} eligible samples across at least ${MODEL_CONFIG.minWindows} windows; ${MODEL_CONFIG.folds} folds` },
    { label: "Minimum Brier improvement", value: `${MODEL_CONFIG.minBrierImprovement.toFixed(3)} vs. the simple baseline` },
    { label: "Rolling accuracy safeguard", value: `Trips below ${LIVE_ACCURACY.minAccuracy * 100}% once ${LIVE_ACCURACY.minSamples} checks are scored (latest ${LIVE_ACCURACY.window})` },
  ] as const;
}
