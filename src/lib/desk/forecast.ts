// Pure, deterministic decision engine. No I/O, no clock reads: `now` is an input.
// Shared by the live browser view and the server checkpoint recorder so both apply identical gates.
import { buildFeatures, normCdf, type Bar, type Features } from "./features";
import { hasAgreedPrices } from "./feed-health";
import { isValidModelParams, scoreValidatedModel, regimeOf, type ModelParams } from "./model";

export { normCdf };
export const BASELINE_VERSION = "baseline-gauss";
export const MARKS = [3, 6, 9, 12] as const;
export type Mark = (typeof MARKS)[number];
export type Signal = "NO SIGNAL" | "NO EDGE" | "ENTER YES" | "ENTER NO";
export type Direction = "UP" | "DOWN";
export type Quality = "HIGH" | "MEDIUM" | "LOW";
export type Gate = "rules" | "reference" | "closed" | "feed" | "features" | "validation" | "anomaly" | "drift" | "accuracy" | "quotes" | "window" | "edge" | null;

export const DEFAULT_FEE_ALLOWANCE = 0.02;
export const LIVE_ACCURACY = { window: 100, minSamples: 30, minAccuracy: 0.5 } as const;

export interface MarketInput {
  ticker: string;
  windowStart: number;
  windowEnd: number;
  reference: number | null;
  yesAsk: number | null;
  noAsk: number | null;
  yesDirection: Direction | null;
  mappingVerified: boolean;
}

export interface LiveInput {
  healthy: boolean;
  median: number | null;
  feedsLive: number;
  spreadPct: number | null;
  /** Per-feed ages; a critical feed (Coinbase/Kraken) older than 4s forces LOW quality. */
  feedList?: { name: string; ageSec: number; critical: boolean }[];
  bars: Bar[]; // closed 1-minute bars, ascending
}

export interface ActiveModel { id: string; version: string; status: string; validated: boolean; params: ModelParams; brier: number | null }

export interface Guards {
  model: ActiveModel | null;
  /** Distinguish a rejected stored model from genuine absence of a model. */
  modelRejected?: boolean;
  modelNote: string; // why there is (or is not) a validated model
  blockingError: string | null;
  driftAlert: string | null;
  accuracyBreaker: string | null;
  feeVerified: boolean;
}

export const NO_GUARDS: Guards = { model: null, modelNote: "Model state not loaded", blockingError: null, driftAlert: null, accuracyBreaker: null, feeVerified: false };

export interface ForecastConfig {
  minEdge: number;
  targetMinSec: number;
  targetMaxSec: number;
  previewMode: boolean;
  extraCost: number;
  manualYesPrice: number | null;
}

export const DEFAULT_CONFIG: ForecastConfig = { minEdge: 0.065, targetMinSec: 180, targetMaxSec: 330, previewMode: false, extraCost: 0.01, manualYesPrice: null };
// Keep server-side alert eligibility aligned with the canonical forecast threshold.
export const MIN_NET_EDGE = DEFAULT_CONFIG.minEdge;

export interface ForecastResult {
  pYes: number | null;
  pUp: number | null; // probability used for the call (calibrated when a model exists, else baseline)
  pUpCalibrated: number | null;
  pUpBaseline: number | null;
  features: Features | null;
  contrib: number[] | null;
  regimeVol: string | null;
  regimeLiq: string | null;
  yesFee: number | null;
  noFee: number | null;
  feeSource: "verified schedule" | "default allowance";
  yesCost: number | null;
  noCost: number | null;
  extraCost: number;
  edgeYes: number | null;
  edgeNo: number | null;
  netEdge: number | null;
  side: "YES" | "NO" | null;
  signal: Signal;
  gate: Gate;
  reason: string;
  quality: Quality;
  secondsLeft: number;
  inTargetWindow: boolean;
  modelVersion: string;
  modelId: string | null;
  modelValidated: boolean;
}

export function ema(previous: number | null, price: number, dt: number, tau: number): number {
  return previous == null ? price : previous + -Math.expm1(-Math.max(0, dt) / tau) * (price - previous);
}

export function ev(p: number, cost: number, fee: number, extra = 0): number | null {
  if (![p, cost, fee, extra].every(Number.isFinite)) return null;
  if (p < 0 || p > 1 || cost < 0 || cost > 1 || fee < 0 || extra < 0) return null;
  return p - cost - fee - extra;
}

/** Kalshi published quadratic taker fee for one contract: ceil(0.07 × P × (1 − P)) to the next cent. */
export function kalshiTakerFee(price: number | null): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  return Math.ceil(0.07 * price * (1 - price) * 100 - 1e-9) / 100;
}

export function feeFor(price: number | null, verified: boolean): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0 || price >= 1) return null;
  return verified ? kalshiTakerFee(price) : DEFAULT_FEE_ALLOWANCE;
}

export function dueMark(start: number, minute: number, now: number, grace = 5000) {
  const scheduledAt = start + minute * 60000;
  if (now < scheduledAt) return null;
  return { scheduledAt, missed: now - scheduledAt > grace };
}

/** Freeze due marks at evidence-collection start; later marks require a later evidence sample. */
export function dueMarksForCapture(start: number, minutes: readonly number[], collectionStartedAt: number, capturedAt: number, grace = 5000, evidenceAvailable = true) {
  return minutes.flatMap((minute) => {
    const began = dueMark(start, minute, collectionStartedAt, grace);
    if (!began) return [];
    const completed = dueMark(start, minute, capturedAt, grace);
    return [{ minute, scheduledAt: began.scheduledAt, missed: began.missed || (evidenceAvailable && (!completed || completed.missed)) }];
  });
}

/** Rolling live-accuracy circuit breaker over the most recent settled signals. */
export function accuracyBreaker(outcomes: boolean[]): { tripped: boolean; n: number; accuracy: number | null } {
  const last = outcomes.slice(-LIVE_ACCURACY.window);
  const n = last.length;
  const accuracy = n ? last.filter(Boolean).length / n : null;
  return { tripped: n >= LIVE_ACCURACY.minSamples && accuracy != null && accuracy < LIVE_ACCURACY.minAccuracy, n, accuracy };
}

export function signalLabel(signal: string, yesDirection: Direction | null): string {
  const opp = (d: Direction | null) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : "?");
  if (signal === "ENTER YES" || signal === "BUY YES") return `ENTER YES/${yesDirection ?? "?"}`;
  if (signal === "ENTER NO" || signal === "BUY NO") return `ENTER NO/${opp(yesDirection)}`;
  if (signal === "NO BET") return "NO SIGNAL";
  return signal;
}

export const CRITICAL_FEED_MAX_AGE_SEC = 4;
export const MIN_LIVE_CLOSED_BARS = 61;
export const MAX_MARKET_QUOTE_AGE_MS = CRITICAL_FEED_MAX_AGE_SEC * 1000;

export function hasFreshMarketQuote(fetchedAt: number, observedAt: number): boolean {
  const ageMs = observedAt - fetchedAt;
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= MAX_MARKET_QUOTE_AGE_MS;
}

function quality(live: LiveInput): Quality {
  const criticalSources = ["coinbase", "kraken"];
  const criticalFeedUnavailable = criticalSources.some((source) => {
    const feed = live.feedList?.find((f) => f.name.toLowerCase() === source);
    return !feed || !Number.isFinite(feed.ageSec) || feed.ageSec < 0 || feed.ageSec > CRITICAL_FEED_MAX_AGE_SEC;
  });
  if (criticalFeedUnavailable || !hasAgreedPrices(live.spreadPct)) return "LOW";
  if (live.feedsLive >= 3 && live.bars.length >= MIN_LIVE_CLOSED_BARS && (live.spreadPct ?? 1) < 0.15) return "HIGH";
  if (live.feedsLive >= 2 && live.bars.length >= MIN_LIVE_CLOSED_BARS) return "MEDIUM";
  return "LOW";
}

function fmtSec(s: number) {
  const m = Math.floor(Math.max(0, s) / 60);
  const r = Math.floor(Math.max(0, s) % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function forecast(input: { market: MarketInput | null; config: ForecastConfig; live: LiveInput; guards: Guards; now: number }): ForecastResult {
  const { market, config, live, guards, now } = input;
  // Only a validated current-production model may influence an operational
  // forecast or its persisted checkpoint. Research candidates stay isolated.
  const model = guards.model?.status === "current_production" && guards.model.validated === true ? guards.model : null;
  const base: ForecastResult = {
    pYes: null, pUp: null, pUpCalibrated: null, pUpBaseline: null, features: null, contrib: null, regimeVol: null, regimeLiq: null,
    yesFee: null, noFee: null, feeSource: guards.feeVerified ? "verified schedule" : "default allowance", yesCost: null, noCost: null,
    extraCost: config.extraCost, edgeYes: null, edgeNo: null, netEdge: null, side: null, signal: "NO SIGNAL", gate: null,
    reason: "Waiting for verified market and feed evidence", quality: quality(live), secondsLeft: 0, inTargetWindow: false,
    modelVersion: BASELINE_VERSION, modelId: null, modelValidated: false,
  };
  const no = (r: ForecastResult, gate: Gate, reason: string): ForecastResult => ({ ...r, signal: "NO SIGNAL", gate, reason });
  if (!market) return no(base, "rules", base.reason);
  // Preserve the exact 15-minute contract identity in every caller,
  // including worker and research preview. Invalid timing is not a forecast.
  if (![market.windowStart, market.windowEnd, now].every(Number.isFinite) ||
      market.windowEnd-market.windowStart!==900_000 || market.windowEnd%900_000!==0 ||
      now<market.windowStart) return no(base,"rules","Contract window timing unverified");
  const secondsLeft = Math.max(0, (market.windowEnd - now) / 1000);
  const inTargetWindow = secondsLeft >= config.targetMinSec && secondsLeft <= config.targetMaxSec;
  const out: ForecastResult = { ...base, secondsLeft, inTargetWindow };

  if (!market.mappingVerified || (market.yesDirection !== "UP" && market.yesDirection !== "DOWN")) return no(out, "rules", "Contract rules SHA-256 / YES mapping unverified");
  if (market.reference == null || !Number.isFinite(market.reference) || market.reference <= 0) return no(out, "reference", "Official window strike not published yet");
  if (secondsLeft <= 0) return no(out, "closed", "Window closed — awaiting official settlement");
  if (guards.modelRejected === true || (guards.model?.status === "current_production" && !isValidModelParams(guards.model.params))) return no(out, "validation", "Stored model or calibration invalid — awaiting retrain");
  if (!live.healthy || live.median == null) return no(out, "feed", "Spot feed stale or incomplete");
  if (out.quality === "LOW") return no(out, "feed", "Data quality LOW — stale, incomplete or disagreeing exchange feeds");

  const fr = buildFeatures({ bars: live.bars, price: live.median, strike: market.reference, remMin: secondsLeft / 60 });
  if (!fr.ok) return no(out, "features", `Feature data incomplete: ${fr.reason}`);
  const f = fr.f;
  const pUpBaseline = f.baseP;
  // A malformed persisted model is never scored or labeled as validated.
  const score = model ? scoreValidatedModel(model.params, f.x) : null;
  if (model && !score) return no(out, "validation", "Stored model or calibration invalid — awaiting retrain");
  const pUpCalibrated = score?.p ?? null;
  const pUp = Math.min(0.99, Math.max(0.01, pUpCalibrated ?? pUpBaseline));
  const pYes = market.yesDirection === "UP" ? pUp : 1 - pUp;
  const reg = regimeOf(score && model ? model.params : null, f.sigma, f.vol30);

  const yesCost = config.manualYesPrice ?? market.yesAsk;
  const noCost = market.noAsk ?? (config.manualYesPrice != null ? 1 - config.manualYesPrice : null);
  const yesFee = feeFor(yesCost, guards.feeVerified);
  const noFee = feeFor(noCost, guards.feeVerified);
  const edgeYes = yesCost != null && yesFee != null ? ev(pYes, yesCost, yesFee, config.extraCost) : null;
  const edgeNo = noCost != null && noFee != null ? ev(1 - pYes, noCost, noFee, config.extraCost) : null;
  let side: "YES" | "NO" | null = null;
  let netEdge: number | null = null;
  if (edgeYes != null && (edgeNo == null || edgeYes >= edgeNo)) { side = "YES"; netEdge = edgeYes; }
  else if (edgeNo != null) { side = "NO"; netEdge = edgeNo; }

  const scored: ForecastResult = {
    ...out, pYes, pUp, pUpCalibrated, pUpBaseline, features: f, contrib: score?.contrib ?? null,
    modelVersion: score && model ? model.version : BASELINE_VERSION,
    modelId: score && model ? model.id : null,
    modelValidated: !!score && !!model && model.validated === true && model.status === "current_production",
    regimeVol: reg.vol, regimeLiq: reg.liq, yesFee, noFee, yesCost, noCost, edgeYes, edgeNo, netEdge, side,
  };
  const pct = netEdge == null ? "n/a" : `${netEdge >= 0 ? "+" : ""}${(netEdge * 100).toFixed(1)}%`;

  if (!inTargetWindow && !config.previewMode) return no(scored, "window", `Outside 3:00–5:30 actionable window (${fmtSec(secondsLeft)} left) · best net edge ${pct}`);
  if (!model || !scored.modelValidated) return no(scored, "validation", `No walk-forward validated model · ${guards.modelNote}`);
  if (guards.blockingError) return no(scored, "anomaly", `High-severity anomaly open: ${guards.blockingError}`);
  if (guards.driftAlert) return no(scored, "drift", `Drift circuit breaker: ${guards.driftAlert}`);
  if (guards.accuracyBreaker) return no(scored, "accuracy", `Live accuracy breaker: ${guards.accuracyBreaker}`);
  if (!guards.feeVerified) return no(scored, "quotes", "Fee schedule unverified — estimated costs are research only");
  if (netEdge == null || side == null) return no(scored, "quotes", "Quotes or fees unavailable — cannot price edge");
  // Avoid rejecting a mathematically exact threshold edge due to binary floating-point subtraction.
  if (netEdge + Number.EPSILON < config.minEdge) return { ...scored, signal: "NO EDGE", gate: "edge", reason: `Net edge ${pct} below ${(config.minEdge * 100).toFixed(1)}% minimum` };
  const where = inTargetWindow ? "inside 3:00–5:30 actionable window" : "preview mode · outside target window";
  return { ...scored, signal: side === "YES" ? "ENTER YES" : "ENTER NO", gate: null, reason: `Net edge ${pct} ${where}` };
}

/** Verifies the YES/NO mapping from official rules text. Returns the YES direction or null. */
export function verifyRules(m: { ticker: string; market_type?: string; strike_type?: string; rules_primary?: string; floor_strike?: number | null }, series: string): { yesDirection: Direction | null; note: string } {
  if (!m.ticker.startsWith(`${series}-`)) return { yesDirection: null, note: "Ticker does not belong to series" };
  if (m.market_type !== "binary") return { yesDirection: null, note: "Not a binary market" };
  const rules = m.rules_primary ?? "";
  const atLeast = /\bis at least\b/i.test(rules) && /resolves to Yes/i.test(rules);
  if (m.strike_type === "greater_or_equal" && atLeast) return { yesDirection: "UP", note: "YES = settles at or above reference" };
  if (m.strike_type === "less" && /\bis (below|less than)\b/i.test(rules)) return { yesDirection: "DOWN", note: "YES = settles below reference" };
  return { yesDirection: null, note: `Unrecognized rule template (${m.strike_type ?? "?"})` };
}
