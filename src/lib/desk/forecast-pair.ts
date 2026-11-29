import { DEFAULT_CONFIG, forecast, hasFreshMarketQuote, type ForecastConfig, type ForecastResult, type Guards, type LiveInput, type MarketInput } from "./forecast";

type Args = { market: MarketInput & { fetchedAt: number }; live: LiveInput; guards: Guards; now: number };
function evaluate(args: Args, config: ForecastConfig): ForecastResult {
  const computed = forecast({ ...args, config });
  return hasFreshMarketQuote(args.market.fetchedAt, args.now) ? computed : {
    ...computed, edgeYes: null, edgeNo: null, netEdge: null, side: null,
    signal: "NO SIGNAL", gate: "feed", quality: "LOW", reason: "Kalshi market quote older than four seconds",
  };
}

/** Hypothetical inputs are display-only; notification eligibility uses the canonical forecast. */
export function evaluateForecastPair(args: Args, preview: boolean, manualYesPrice: number | null) {
  const canonical = evaluate(args, DEFAULT_CONFIG);
  const display = preview || manualYesPrice !== null
    ? evaluate(args, { ...DEFAULT_CONFIG, previewMode: preview, manualYesPrice })
    : canonical;
  return { canonical, display };
}
