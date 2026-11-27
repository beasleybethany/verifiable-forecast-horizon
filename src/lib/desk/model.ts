// Pure model + validation engine: StandardScaler → L2 logistic regression (C = 0.5) → isotonic calibration,
// chronological expanding-window walk-forward (5 folds) and the promotion gate against the Φ(z) baseline.
import { FEATURE_NAMES, FEATURE_VERSION } from "./features";

export const MODEL_CONFIG = {
  C: 0.5,
  folds: 5,
  calibrationShare: 0.2,
  minBrierImprovement: 0.002,
  minSamples: 600,
  minWindows: 60,
  bins: [0, 0.4, 0.45, 0.5, 0.55, 0.6, 1.0],
  confident: 0.1, // |p − 0.5| ≥ 0.1 counts as a directional signal for false-signal frequency
  eceTolerance: 0.01,
  falseSignalTolerance: 0.02,
} as const;

export interface Sample { key: number; t: number; x: number[]; y: 0 | 1; baseP: number; sigma: number; vol30: number }

export interface Isotonic { x: number[]; y: number[] }
export interface ModelParams {
  featureVersion: string;
  featureNames: string[];
  mean: number[];
  std: number[];
  w: number[];
  b: number;
  iso: Isotonic;
  regime: { sigma: [number, number]; vol30: [number, number] };
}

const objectValue = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finiteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const finiteVector = (v: unknown, length?: number): v is number[] =>
  Array.isArray(v) && (length === undefined || v.length === length) && Array.from(v).every(finiteNumber);

/** Persisted JSON is untrusted. Legacy models without exact feature metadata require retraining. */
export function isValidModelParams(value: unknown): value is ModelParams {
  if (!objectValue(value) || value["featureVersion"] !== FEATURE_VERSION) return false;
  const names = value["featureNames"];
  const d = FEATURE_NAMES.length;
  if (!Array.isArray(names) || names.length !== d || !FEATURE_NAMES.every((name, i) => names[i] === name)) return false;
  const mean = value["mean"], std = value["std"], w = value["w"], b = value["b"];
  if (!finiteVector(mean, d) || !finiteVector(std, d) || std.some((v) => v <= 0) ||
      !finiteVector(w, d) || !finiteNumber(b)) return false;
  const iso = value["iso"];
  if (!objectValue(iso)) return false;
  const x = iso["x"], y = iso["y"];
  if (!finiteVector(x) || !x.length || !finiteVector(y, x.length)) return false;
  if (x.some((v, i) => v < 0 || v > 1 || (i > 0 && v <= x[i - 1]!))) return false;
  if (y.some((v, i) => v < 0 || v > 1 || (i > 0 && v < y[i - 1]!))) return false;
  const regime = value["regime"];
  if (!objectValue(regime)) return false;
  const orderedPair = (v: unknown) => finiteVector(v, 2) && v[0]! >= 0 && v[1]! >= v[0]!;
  return orderedPair(regime["sigma"]) && orderedPair(regime["vol30"]);
}

export const sigmoid = (s: number) => (s >= 0 ? 1 / (1 + Math.exp(-s)) : Math.exp(s) / (1 + Math.exp(s)));
const PMIN = 0.005;
const clampP = (p: number) => Math.min(1 - PMIN, Math.max(PMIN, p));

function solve(A: number[][], bvec: number[]): number[] {
  const n = bvec.length;
  const M = A.map((row, i) => [...row, bvec[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / d;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => (Math.abs(row[i]!) < 1e-12 ? 0 : row[n]! / row[i]!));
}

export function fitScaler(X: number[][]) {
  const d = X[0]?.length ?? 0;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j]!, 0) / X.length);
  const std = Array.from({ length: d }, (_, j) => {
    const v = X.reduce((a, r) => a + (r[j]! - mean[j]!) ** 2, 0) / X.length;
    return v > 1e-12 ? Math.sqrt(v) : 1;
  });
  return { mean, std };
}

export const scale = (x: number[], mean: number[], std: number[]) => x.map((v, j) => (v - mean[j]!) / std[j]!);

/** L2-regularized logistic regression via Newton/IRLS. Objective: ½‖w‖² + C·Σ logloss (intercept unpenalized). */
export function fitLogistic(Z: number[][], y: number[], C: number, iters = 30): { w: number[]; b: number } {
  const d = Z[0]?.length ?? 0;
  let beta = new Array(d + 1).fill(0); // [w..., b]
  for (let it = 0; it < iters; it++) {
    const g = new Array(d + 1).fill(0);
    const H = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0));
    for (let i = 0; i < Z.length; i++) {
      const zi = [...Z[i]!, 1];
      const p = sigmoid(zi.reduce((a, v, j) => a + v * beta[j], 0));
      const r = C * (p - y[i]!);
      const s = C * p * (1 - p);
      for (let j = 0; j <= d; j++) {
        g[j] += r * zi[j]!;
        for (let k = 0; k <= d; k++) H[j]![k]! += s * zi[j]! * zi[k]!;
      }
    }
    for (let j = 0; j < d; j++) { g[j] += beta[j]; H[j]![j]! += 1; }
    H[d]![d]! += 1e-9;
    const step = solve(H, g);
    beta = beta.map((v: number, j: number) => v - step[j]!);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return { w: beta.slice(0, d), b: beta[d] };
}

/** Pool-adjacent-violators isotonic fit; prediction interpolates between block ends and clips outside. */
export function fitIsotonic(scores: number[], y: number[]): Isotonic {
  const idx = scores.map((_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
  const blocks: { lo: number; hi: number; sum: number; n: number }[] = [];
  const groups: typeof blocks = [];
  for (const i of idx) {
    const score = scores[i]!;
    const last = groups.at(-1);
    if (last && last.hi === score) { last.sum += y[i]!; last.n++; }
    else groups.push({ lo: score, hi: score, sum: y[i]!, n: 1 });
  }
  for (const group of groups) {
    blocks.push(group);
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2]!;
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { lo: a.lo, hi: b.hi, sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (const b of blocks) {
    const v = b.sum / b.n;
    xs.push(b.lo); ys.push(v);
    if (b.hi > b.lo) { xs.push(b.hi); ys.push(v); }
  }
  return { x: xs, y: ys };
}

export function predictIsotonic(iso: Isotonic, s: number): number {
  const { x, y } = iso;
  if (!x.length) return s;
  if (s <= x[0]!) return y[0]!;
  if (s >= x[x.length - 1]!) return y[y.length - 1]!;
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x[m]! <= s) lo = m; else hi = m; }
  const span = x[hi]! - x[lo]!;
  return span > 0 ? y[lo]! + ((s - x[lo]!) / span) * (y[hi]! - y[lo]!) : y[hi]!;
}

export function rawScore(p: ModelParams, x: number[]): number {
  const z = scale(x, p.mean, p.std);
  return sigmoid(z.reduce((a, v, j) => a + v * p.w[j]!, p.b));
}
export const predict = (p: ModelParams, x: number[]) => clampP(predictIsotonic(p.iso, rawScore(p, x)));
/** Per-feature contribution to the logit (w_j × standardized x_j). Positive pushes toward UP. */
export const contributions = (p: ModelParams, x: number[]) => scale(x, p.mean, p.std).map((v, j) => v * p.w[j]!);

/** Return null instead of scoring malformed inputs or numerically invalid logits. */
export function scoreValidatedModel(params: unknown, x: unknown): { p: number; contrib: number[] } | null {
  if (!isValidModelParams(params) || !finiteVector(x, FEATURE_NAMES.length)) return null;
  const z = scale(x, params.mean, params.std);
  if (!z.every(Number.isFinite)) return null;
  const contrib = z.map((v, j) => v * params.w[j]!);
  if (!contrib.every(Number.isFinite)) return null;
  const logit = contrib.reduce((sum, v) => sum + v, params.b);
  if (!Number.isFinite(logit)) return null;
  const p = clampP(predictIsotonic(params.iso, sigmoid(logit)));
  return Number.isFinite(p) ? { p, contrib } : null;
}

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};

export function regimeOf(p: ModelParams | null, sigma: number | null, vol30: number | null) {
  const lab = (v: number | null, [a, b]: [number, number]) => (v == null ? null : v < a ? "low" : v > b ? "high" : "normal");
  return { vol: p ? lab(sigma, p.regime.sigma) : null, liq: p ? lab(vol30, p.regime.vol30) : null };
}

/** Groups samples by window and returns window keys in chronological order (never shuffled). */
function windowsOf(samples: Sample[]) {
  return [...new Set(samples.map((s) => s.key))].sort((a, b) => a - b);
}

export function trainModel(samples: Sample[], C: number = MODEL_CONFIG.C): ModelParams {
  const keys = windowsOf(samples);
  const cut = keys[Math.floor(keys.length * (1 - MODEL_CONFIG.calibrationShare))] ?? Infinity;
  const fit = samples.filter((s) => s.key < cut);
  const cal = samples.filter((s) => s.key >= cut);
  const { mean, std } = fitScaler(fit.map((s) => s.x));
  const { w, b } = fitLogistic(fit.map((s) => scale(s.x, mean, std)), fit.map((s) => s.y), C);
  const partial: ModelParams = { featureVersion: FEATURE_VERSION, featureNames: [...FEATURE_NAMES], mean, std, w, b, iso: { x: [], y: [] }, regime: { sigma: [0, 0], vol30: [0, 0] } };
  const iso = cal.length >= 20 ? fitIsotonic(cal.map((s) => rawScore(partial, s.x)), cal.map((s) => s.y)) : { x: [], y: [] };
  const sig = samples.map((s) => s.sigma);
  const vol = samples.map((s) => s.vol30);
  return { ...partial, iso, regime: { sigma: [quantile(sig, 1 / 3), quantile(sig, 2 / 3)], vol30: [quantile(vol, 1 / 3), quantile(vol, 2 / 3)] } };
}

export const brier = (p: number[], y: number[]) => (p.length ? p.reduce((a, v, i) => a + (v - y[i]!) ** 2, 0) / p.length : NaN);
export const logloss = (p: number[], y: number[]) =>
  p.length ? -p.reduce((a, v, i) => { const q = clampP(v); return a + (y[i] ? Math.log(q) : Math.log(1 - q)); }, 0) / p.length : NaN;

export interface CalBin { lo: number; hi: number; n: number; meanP: number | null; observed: number | null }
export function calibrationBins(p: number[], y: number[], edges: readonly number[] = MODEL_CONFIG.bins): CalBin[] {
  return edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1]!;
    const last = i === edges.length - 2;
    const idx = p.map((v, k) => k).filter((k) => p[k]! >= lo && (last ? p[k]! <= hi : p[k]! < hi));
    return {
      lo, hi, n: idx.length,
      meanP: idx.length ? idx.reduce((a, k) => a + p[k]!, 0) / idx.length : null,
      observed: idx.length ? idx.reduce((a, k) => a + y[k]!, 0) / idx.length : null,
    };
  });
}
export const ece = (bins: CalBin[], total: number) =>
  total ? bins.reduce((a, b) => a + (b.n && b.meanP != null && b.observed != null ? (b.n / total) * Math.abs(b.meanP - b.observed) : 0), 0) : NaN;

export function falseSignal(p: number[], y: number[]) {
  const idx = p.map((_, i) => i).filter((i) => Math.abs(p[i]! - 0.5) >= MODEL_CONFIG.confident);
  const wrong = idx.filter((i) => (p[i]! >= 0.5 ? 1 : 0) !== y[i]).length;
  return { n: idx.length, rate: idx.length ? wrong / idx.length : null };
}

export interface FoldResult { fold: number; trainWindows: number; testWindows: number; nTest: number; modelBrier: number; baselineBrier: number; modelLogloss: number; baselineLogloss: number }
export interface WalkForwardResult {
  ok: boolean;
  reason?: string;
  nSamples: number;
  nWindows: number;
  folds: FoldResult[];
  modelBrier: number;
  baselineBrier: number;
  brierImprovement: number;
  modelLogloss: number;
  baselineLogloss: number;
  calibration: { model: CalBin[]; baseline: CalBin[]; eceModel: number; eceBaseline: number };
  falseSignal: { model: { n: number; rate: number | null }; baseline: { n: number; rate: number | null } };
  passed: boolean;
  gateReasons: string[];
  final: ModelParams | null;
}

export function evaluateGate(m: Pick<WalkForwardResult, "brierImprovement" | "modelLogloss" | "baselineLogloss" | "calibration" | "falseSignal">): string[] {
  const reasons: string[] = [];
  if (!(m.brierImprovement >= MODEL_CONFIG.minBrierImprovement)) reasons.push(`Brier improvement ${m.brierImprovement.toFixed(4)} < ${MODEL_CONFIG.minBrierImprovement}`);
  if (!(m.modelLogloss <= m.baselineLogloss)) reasons.push(`Log loss worse than baseline (${m.modelLogloss.toFixed(4)} vs ${m.baselineLogloss.toFixed(4)})`);
  if (!(m.calibration.eceModel <= m.calibration.eceBaseline + MODEL_CONFIG.eceTolerance)) reasons.push(`Calibration error worse than baseline (ECE ${m.calibration.eceModel.toFixed(3)} vs ${m.calibration.eceBaseline.toFixed(3)})`);
  const fm = m.falseSignal.model;
  const fb = m.falseSignal.baseline;
  if (fm.n >= 30 && fm.rate != null && fb.rate != null && fm.rate > fb.rate + MODEL_CONFIG.falseSignalTolerance) reasons.push(`False-signal frequency worse than baseline (${(fm.rate * 100).toFixed(1)}% vs ${(fb.rate * 100).toFixed(1)}%)`);
  return reasons;
}

/** Expanding-window walk-forward: 6 chronological window blocks, fold k trains on blocks 0..k−1 and tests on block k. */
export function walkForward(samples: Sample[]): WalkForwardResult {
  const sorted = [...samples].sort((a, b) => a.key - b.key || a.t - b.t);
  const keys = windowsOf(sorted);
  const empty: WalkForwardResult = {
    ok: false, nSamples: sorted.length, nWindows: keys.length, folds: [], modelBrier: NaN, baselineBrier: NaN, brierImprovement: NaN,
    modelLogloss: NaN, baselineLogloss: NaN, calibration: { model: [], baseline: [], eceModel: NaN, eceBaseline: NaN },
    falseSignal: { model: { n: 0, rate: null }, baseline: { n: 0, rate: null } }, passed: false, gateReasons: [], final: null,
  };
  if (sorted.length < MODEL_CONFIG.minSamples || keys.length < MODEL_CONFIG.minWindows) {
    const reason = `Insufficient history: ${sorted.length}/${MODEL_CONFIG.minSamples} samples, ${keys.length}/${MODEL_CONFIG.minWindows} windows`;
    return { ...empty, reason, gateReasons: [reason] };
  }
  const nBlocks = MODEL_CONFIG.folds + 1;
  const bounds = Array.from({ length: nBlocks + 1 }, (_, i) => Math.round((i * keys.length) / nBlocks));
  const pm: number[] = [];
  const pb: number[] = [];
  const ys: number[] = [];
  const folds: FoldResult[] = [];
  for (let k = 1; k <= MODEL_CONFIG.folds; k++) {
    const trainEnd = keys[bounds[k]!]!;
    const testEnd = k === MODEL_CONFIG.folds ? Infinity : keys[bounds[k + 1]!]!;
    const train = sorted.filter((s) => s.key < trainEnd);
    const test = sorted.filter((s) => s.key >= trainEnd && s.key < testEnd);
    const model = trainModel(train);
    const scores = test.map((s) => scoreValidatedModel(model, s.x));
    if (scores.some((s) => s === null)) {
      const reason = `Fold ${k} has invalid model or calibration evidence`;
      return { ...empty, reason, gateReasons: [reason] };
    }
    const fp = scores.map((s) => s!.p);
    const fb = test.map((s) => clampP(s.baseP));
    const fy = test.map((s) => s.y);
    pm.push(...fp); pb.push(...fb); ys.push(...fy);
    folds.push({ fold: k, trainWindows: bounds[k]!, testWindows: (k === MODEL_CONFIG.folds ? keys.length : bounds[k + 1]!) - bounds[k]!, nTest: test.length, modelBrier: brier(fp, fy), baselineBrier: brier(fb, fy), modelLogloss: logloss(fp, fy), baselineLogloss: logloss(fb, fy) });
  }
  const binsM = calibrationBins(pm, ys);
  const binsB = calibrationBins(pb, ys);
  const res = {
    ...empty,
    ok: true,
    folds,
    modelBrier: brier(pm, ys),
    baselineBrier: brier(pb, ys),
    modelLogloss: logloss(pm, ys),
    baselineLogloss: logloss(pb, ys),
    calibration: { model: binsM, baseline: binsB, eceModel: ece(binsM, ys.length), eceBaseline: ece(binsB, ys.length) },
    falseSignal: { model: falseSignal(pm, ys), baseline: falseSignal(pb, ys) },
  };
  res.brierImprovement = res.baselineBrier - res.modelBrier;
  const gateReasons = evaluateGate(res);
  const final = trainModel(sorted);
  if (!isValidModelParams(final)) {
    const reason = "Final model or calibration evidence invalid";
    return { ...res, ok: false, reason, gateReasons: [...gateReasons, reason], passed: false, final: null };
  }
  return { ...res, gateReasons, passed: gateReasons.length === 0, final };
}
