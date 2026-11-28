// Pure feature extraction shared by training (server), live recording (server) and the live view (browser).
// Every feature is computed from closed 1-minute bars plus the current price; nothing reads the clock.

export const FEATURE_VERSION = "fx-v1";
export const FEATURE_NAMES = ["z", "mom3/σ", "mom5/σ", "(rsi−50)/50", "ema_gap/σ", "volratio", "rem"] as const;
export const LOOKBACK_BARS = 61; // 60 one-minute log returns

export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Features {
  sigma: number; // per-minute log-return volatility, 60m rolling
  mom3: number;
  mom5: number;
  rsi: number;
  emaGap: number; // EMA9 / EMA21 − 1
  volratio: number; // last bar volume / 30m mean volume
  vol30: number; // 30m summed volume (liquidity regime input)
  rem: number; // minutes remaining
  z: number;
  baseP: number; // naive Gaussian baseline Φ(z)
  x: number[];
}

export type FeatureResult = { ok: true; f: Features } | { ok: false; reason: string };

export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export function rsi14(closes: number[]): number {
  const n = 14;
  if (closes.length < n + 1) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export function barEma(closes: number[], n: number): number | null {
  if (!closes.length) return null;
  const a = 2 / (n + 1);
  let e = closes[0]!;
  for (let i = 1; i < closes.length; i++) e = a * closes[i]! + (1 - a) * e;
  return e;
}

const clip = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * bars: closed 1-minute bars, ascending; the last one is the most recently closed minute.
 * price: current price (equal to the last close at an exact checkpoint mark).
 */
export function buildFeatures(args: { bars: Bar[]; price: number; strike: number; remMin: number }): FeatureResult {
  const { price, strike } = args;
  if (!Number.isFinite(price) || !Number.isFinite(strike) || price <= 0 || strike <= 0) return { ok: false, reason: "Price or strike unavailable" };
  if (!Number.isFinite(args.remMin) || args.remMin <= 0) return { ok: false, reason: "Invalid time remaining" };
  if (args.bars.length < LOOKBACK_BARS) return { ok: false, reason: `Need ${LOOKBACK_BARS} one-minute bars, have ${args.bars.length}` };
  const bars = args.bars.slice(-LOOKBACK_BARS);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    if (!Number.isSafeInteger(b.t) || b.t % 60_000 !== 0 || ![b.c, b.v].every(Number.isFinite) || b.c <= 0 || b.v < 0) return { ok: false, reason: "Corrupted bar (non-finite or non-positive)" };
    if (i > 0 && b.t - bars[i - 1]!.t !== 60_000) return { ok: false, reason: "Missing 1-minute candles in lookback" };
  }
  const closes = bars.map((b) => b.c);
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const r = Math.log(closes[i]! / closes[i - 1]!);
    if (!Number.isFinite(r) || Math.abs(r) > 0.2) return { ok: false, reason: "Corrupted bar (>20% one-minute move)" };
    rets.push(r);
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sigma = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  if (!Number.isFinite(sigma) || !(sigma > 0)) return { ok: false, reason: "Zero volatility in lookback" };
  const n = closes.length;
  const mom3 = Math.log(price / closes[n - 1 - 3]!);
  const mom5 = Math.log(price / closes[n - 1 - 5]!);
  const rsi = rsi14(closes);
  const e9 = barEma(closes, 9)!;
  const e21 = barEma(closes, 21)!;
  const emaGap = e9 / e21 - 1;
  const last30 = bars.slice(-30).map((b) => b.v);
  const vol30 = last30.reduce((a, b) => a + b, 0);
  const meanVol = vol30 / 30;
  const volratio = meanVol > 0 ? bars[n - 1]!.v / meanVol : 1;
  const rem = Math.max(args.remMin, 0.05);
  const rawZ = Math.log(price / strike) / (sigma * Math.sqrt(rem));
  if (![mom3, mom5, rsi, emaGap, vol30, volratio, rem, rawZ].every(Number.isFinite)) return { ok: false, reason: "Non-finite derived feature" };
  const z = clip(rawZ, -10, 10);
  const baseP = normCdf(z);
  const raw = [z, mom3 / sigma, mom5 / sigma, (rsi - 50) / 50, emaGap / sigma, volratio, rem];
  if (!raw.every(Number.isFinite)) return { ok: false, reason: "Non-finite model feature" };
  const x = raw.map((v) => clip(v, -50, 50));
  return { ok: true, f: { sigma, mom3, mom5, rsi, emaGap, volratio, vol30, rem, z, baseP, x } };
}

/** Fills short gaps (≤ maxGap missing minutes) with flat zero-volume bars; longer gaps are left so features reject them. */
export function fillGaps(bars: Bar[], maxGap = 3): { bars: Bar[]; filled: number } {
  const out: Bar[] = [];
  let filled = 0;
  for (const b of bars) {
    const prev = out[out.length - 1];
    if (prev) {
      const missing = Math.round((b.t - prev.t) / 60_000) - 1;
      if (missing > 0 && missing <= maxGap) {
        for (let k = 1; k <= missing; k++) out.push({ t: prev.t + k * 60_000, o: prev.c, h: prev.c, l: prev.c, c: prev.c, v: 0 });
        filled += missing;
      }
    }
    out.push(b);
  }
  return { bars: out, filled };
}
