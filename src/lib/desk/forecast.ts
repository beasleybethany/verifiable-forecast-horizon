// Pure, deterministic probability + EV engine. No I/O, no clock reads: `now` is an input.
// Shared by the live browser view and the server checkpoint recorder so both use one model.

export const MODEL_VERSION = "gbm-avg-v1";
export const MARKS = [3, 6, 9, 12] as const;
export type Mark = (typeof MARKS)[number];
export type Signal = "NO BET" | "BUY YES" | "BUY NO";
export type Direction = "UP" | "DOWN";
export type Quality = "HIGH" | "MEDIUM" | "LOW";

export interface MarketInput {
  ticker: string;
  windowStart: number; // ms
  windowEnd: number; // ms
  reference: number | null; // official strike / window reference
  yesAsk: number | null; // dollars 0..1
  noAsk: number | null;
  yesDirection: Direction | null; // verified mapping from rules text, never assumed
  mappingVerified: boolean;
  settlementAvgSec: number; // 60 = 60s average settlement, 0 = point close
}

export interface PriceInput {
  healthy: boolean;
  median: number | null;
  feedsLive: number;
  spreadPct: number | null;
  sigmaPerSqrtSec: number | null; // realized vol of log price, per sqrt(second)
  sigmaSamples: number;
  ema9: number | null;
  ema21: number | null;
  settleAvg60: number | null; // rolling 60s average of the composite
}

export interface ForecastConfig {
  minEdge: number; // 0.05 = 5 percentage points
  targetMinSec: number; // 180
  targetMaxSec: number; // 300
  previewMode: boolean;
  extraCost: number; // slippage / adverse-selection buffer, dollars per contract
  manualYesPrice: number | null; // dollars 0..1
}

export const DEFAULT_CONFIG: ForecastConfig = {
  minEdge: 0.05,
  targetMinSec: 180,
  targetMaxSec: 300,
  previewMode: false,
  extraCost: 0.01,
  manualYesPrice: null,
};

export interface ForecastResult {
  pYes: number | null;
  pUp: number | null;
  yesFee: number | null;
  noFee: number | null;
  yesCost: number | null;
  noCost: number | null;
  extraCost: number;
  edgeYes: number | null;
  edgeNo: number | null;
  netEdge: number | null;
  side: "YES" | "NO" | null;
  signal: Signal;
  reason: string;
  quality: Quality;
  secondsLeft: number;
  inTargetWindow: boolean;
  modelVersion: string;
}

export function ema(previous: number | null, price: number, dt: number, tau: number): number {
  return previous == null ? price : previous + -Math.expm1(-Math.max(0, dt) / tau) * (price - previous);
}

export function ev(p: number, cost: number, fee: number, extra = 0): number | null {
  if (![p, cost, fee, extra].every(Number.isFinite)) return null;
  if (p < 0 || p > 1 || cost < 0 || cost > 1 || fee < 0 || extra < 0) return null;
  return p - cost - fee - extra;
}

/** Kalshi published taker fee for one contract: ceil(0.07 × P × (1 − P)) to the next cent. */
export function kalshiTakerFee(price: number | null): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  return Math.ceil(0.07 * price * (1 - price) * 100 - 1e-9) / 100;
}

export function dueMark(start: number, minute: number, now: number, grace = 5000) {
  const scheduledAt = start + minute * 60000;
  if (now < scheduledAt) return null;
  return { scheduledAt, missed: now - scheduledAt > grace };
}

export function normCdf(x: number): number {
  // Abramowitz–Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Realized volatility of log returns from evenly spaced closes, per sqrt(second). */
export function realizedSigma(closes: number[], spacingSec: number): { sigma: number | null; samples: number } {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1] ?? 0;
    const b = closes[i] ?? 0;
    if (a > 0 && b > 0) r.push(Math.log(b / a));
  }
  if (r.length < 10) return { sigma: null, samples: r.length };
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return { sigma: Math.sqrt(v) / Math.sqrt(spacingSec), samples: r.length };
}

/**
 * P(settlement value >= reference). Settlement is either a point close or the average of the final
 * `avgSec` seconds; averaging lowers the variance of the unknown part.
 */
export function probabilityUp(args: {
  spot: number;
  reference: number;
  secondsLeft: number;
  sigma: number;
  avgSec: number;
  driftPerSec: number; // price units per second
  observedAvg: number | null;
}): number {
  const { spot, reference, secondsLeft: tau, sigma, avgSec, driftPerSec, observedAvg } = args;
  if (tau <= 0) return spot >= reference ? 1 : 0;
  let center = spot + 0.5 * driftPerSec * tau;
  let varTime: number;
  if (avgSec > 0 && tau > avgSec) {
    varTime = tau - avgSec + avgSec / 3;
  } else if (avgSec > 0) {
    const w = tau / avgSec; // unknown fraction of the averaging window
    const known = observedAvg ?? spot;
    center = (1 - w) * known + w * (spot + 0.25 * driftPerSec * tau);
    varTime = (w * w * tau) / 3;
  } else {
    varTime = tau;
  }
  const sd = sigma * Math.sqrt(Math.max(varTime, 1e-6));
  if (!(sd > 0) || !(center > 0)) return center >= reference ? 1 : 0;
  const z = Math.log(center / reference) / sd;
  return normCdf(z);
}

function quality(prices: PriceInput): Quality {
  if (prices.feedsLive >= 3 && prices.sigmaSamples >= 30 && (prices.spreadPct ?? 1) < 0.15) return "HIGH";
  if (prices.feedsLive >= 2 && prices.sigmaSamples >= 15) return "MEDIUM";
  return "LOW";
}

function fmtSec(s: number) {
  const m = Math.floor(Math.max(0, s) / 60);
  const r = Math.floor(Math.max(0, s) % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function forecast(input: {
  market: MarketInput | null;
  config: ForecastConfig;
  prices: PriceInput;
  now: number;
}): ForecastResult {
  const { market, config, prices, now } = input;
  const q = quality(prices);
  const base: ForecastResult = {
    pYes: null, pUp: null, yesFee: null, noFee: null, yesCost: null, noCost: null,
    extraCost: config.extraCost, edgeYes: null, edgeNo: null, netEdge: null, side: null,
    signal: "NO BET", reason: "Waiting for verified market and feed evidence", quality: q,
    secondsLeft: 0, inTargetWindow: false, modelVersion: MODEL_VERSION,
  };
  if (!market) return base;
  const secondsLeft = Math.max(0, (market.windowEnd - now) / 1000);
  const inTargetWindow = secondsLeft >= config.targetMinSec && secondsLeft <= config.targetMaxSec;
  const out: ForecastResult = { ...base, secondsLeft, inTargetWindow };

  if (!market.mappingVerified || !market.yesDirection) return { ...out, reason: "Contract rules / YES mapping unverified" };
  if (market.reference == null || !Number.isFinite(market.reference)) return { ...out, reason: "Official window reference not published yet" };
  if (!prices.healthy || prices.median == null) return { ...out, reason: "Spot feed stale or unavailable" };
  if (prices.sigmaPerSqrtSec == null) return { ...out, reason: "Not enough price history to estimate volatility" };
  if (secondsLeft <= 0) return { ...out, reason: "Window closed — awaiting official settlement" };

  const drift = prices.ema9 != null && prices.ema21 != null ? (prices.ema9 - prices.ema21) / 720 : 0;
  const raw = probabilityUp({
    spot: prices.median,
    reference: market.reference,
    secondsLeft,
    sigma: Math.max(prices.sigmaPerSqrtSec, 1e-6),
    avgSec: market.settlementAvgSec,
    driftPerSec: drift,
    observedAvg: prices.settleAvg60,
  });
  const pUp = Math.min(0.99, Math.max(0.01, raw)); // model humility clamp
  const pYes = market.yesDirection === "UP" ? pUp : 1 - pUp;

  const yesCost = config.manualYesPrice ?? market.yesAsk;
  const noCost = market.noAsk ?? (config.manualYesPrice != null ? 1 - config.manualYesPrice : null);
  const yesFee = kalshiTakerFee(yesCost);
  const noFee = kalshiTakerFee(noCost);
  const edgeYes = yesCost != null && yesFee != null ? ev(pYes, yesCost, yesFee, config.extraCost) : null;
  const edgeNo = noCost != null && noFee != null ? ev(1 - pYes, noCost, noFee, config.extraCost) : null;

  let side: "YES" | "NO" | null = null;
  let netEdge: number | null = null;
  if (edgeYes != null && (edgeNo == null || edgeYes >= edgeNo)) { side = "YES"; netEdge = edgeYes; }
  else if (edgeNo != null) { side = "NO"; netEdge = edgeNo; }

  const scored: ForecastResult = { ...out, pYes, pUp, yesFee, noFee, yesCost, noCost, edgeYes, edgeNo, netEdge, side };
  if (netEdge == null || side == null) return { ...scored, reason: "Quotes or fees unavailable — cannot price edge" };

  const pct = `${netEdge >= 0 ? "+" : ""}${(netEdge * 100).toFixed(1)}%`;
  if (!inTargetWindow && !config.previewMode) {
    return { ...scored, reason: `Outside 3–5m target window (${fmtSec(secondsLeft)} left) · best net edge ${pct}` };
  }
  if (netEdge < config.minEdge) {
    return { ...scored, reason: `Net edge ${pct} below ${(config.minEdge * 100).toFixed(1)}% minimum` };
  }
  const where = inTargetWindow ? "inside 3–5m target window" : "preview mode · outside target window";
  return { ...scored, signal: side === "YES" ? "BUY YES" : "BUY NO", reason: `Net edge ${pct} ${where}` };
}

/** Verifies the YES/NO mapping from official rules text. Returns the YES direction or null. */
export function verifyRules(m: {
  ticker: string;
  market_type?: string;
  strike_type?: string;
  rules_primary?: string;
  floor_strike?: number | null;
}, series: string): { yesDirection: Direction | null; note: string } {
  if (!m.ticker.startsWith(`${series}-`)) return { yesDirection: null, note: "Ticker does not belong to series" };
  if (m.market_type !== "binary") return { yesDirection: null, note: "Not a binary market" };
  const rules = m.rules_primary ?? "";
  const atLeast = /\bis at least\b/i.test(rules) && /resolves to Yes/i.test(rules);
  if (m.strike_type === "greater_or_equal" && atLeast) return { yesDirection: "UP", note: "YES = settles at or above reference" };
  if (m.strike_type === "less" && /\bis (below|less than)\b/i.test(rules)) return { yesDirection: "DOWN", note: "YES = settles below reference" };
  return { yesDirection: null, note: `Unrecognized rule template (${m.strike_type ?? "?"})` };
}
