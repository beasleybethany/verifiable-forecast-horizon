// Pure, deterministic post-mortem writer. Uses only stored evidence; never invents causes.
import { FEATURE_NAMES } from "./features";

export interface PostRow {
  id: string;
  minute: number;
  missed: boolean;
  signal: string;
  gate: string | null;
  reason: string | null;
  direction: string | null;
  side: string | null;
  would_side: string | null;
  would_edge: number | null;
  p_up_calibrated: number | null;
  p_up_baseline: number | null;
  yes_ask: number | null;
  no_ask: number | null;
  spot: number | null;
  features: unknown;
  regime_vol: string | null;
  regime_liq: string | null;
  model_version: string;
  outcome_class: string | null;
  net_pnl: number | null;
}

interface StoredFeatures { sigma?: number; volratio?: number; z?: number; mom3?: number; emaGap?: number; contrib?: number[] | null }

const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? "n/a" : `${(v * 100).toFixed(d)}%`);
const cents = (v: number | null | undefined) => (v == null ? "n/a" : `${Math.round(v * 100)}¢`);
const isEnter = (s: string) => s.startsWith("ENTER") || s.startsWith("BUY");

export function samplePhrase(n: number): string {
  if (n < 30) return `Small sample: only ${n} similar settled case${n === 1 ? "" : "s"} (same asset, outcome type and volatility regime) in the last 7 days. Treat this as an anecdote, not a rule.`;
  if (n < 100) return `${n} similar settled cases in the last 7 days. Enough to notice a pattern, not enough to call it causal.`;
  return `${n} similar settled cases in the last 7 days. Still observational: patterns can change with market regime.`;
}

export function buildPost(args: {
  asset: string;
  ticker: string;
  windowEnd: number;
  strike: number | null;
  result: "YES" | "NO";
  officialDirection: "UP" | "DOWN";
  rows: PostRow[];
  similarCount: (outcomeClass: string, regimeVol: string | null) => number;
  minEdge?: number;
  fmtTime: (ms: number) => string;
}) {
  const minEdge = args.minEdge ?? 0.05;
  const scored = args.rows.filter((r) => !r.missed).sort((a, b) => a.minute - b.minute);
  if (!scored.length) return null;
  const enter = scored.find((r) => isEnter(r.signal));
  const blocked = scored.filter((r) => !isEnter(r.signal) && (r.would_edge ?? -1) >= minEdge).sort((a, b) => (b.would_edge ?? 0) - (a.would_edge ?? 0))[0];
  const target = scored.find((r) => r.minute === 11) ?? scored.find((r) => r.minute === 12) ?? scored[scored.length - 1]!;
  const rep = enter ?? blocked ?? target;
  const p = rep.p_up_calibrated ?? rep.p_up_baseline;
  if (!enter && !blocked && (p == null || Math.abs(p - 0.5) < 0.2)) return null; // nothing instructive in a coin-flip window

  const kind = enter ? (rep.net_pnl != null && rep.net_pnl > 0 ? "win" : "loss") : blocked ? "blocked" : "no_signal";
  const call = p == null ? null : p >= 0.5 ? "UP" : "DOWN";
  const right = call === args.officialDirection;
  const when = args.fmtTime(args.windowEnd);
  const strike = args.strike == null ? "the target" : `$${args.strike.toLocaleString("en-US", { maximumFractionDigits: 6 })}`;
  const settledText = `${args.asset} settled ${args.result} for the window ending ${when} ET — the official index finished ${args.officialDirection === "UP" ? "at or above" : "below"} ${strike}.`;

  let plain: string;
  if (enter) {
    plain = `${settledText} At minute ${rep.minute} the desk issued ${rep.signal} with ${pct(rep.would_edge)} estimated net edge (model P(up) ${pct(p)}). The paper trade ${rep.net_pnl != null && rep.net_pnl > 0 ? "won" : "lost"} ${rep.net_pnl == null ? "" : `${(Math.abs(rep.net_pnl) * 100).toFixed(1)}¢`}.`;
  } else if (blocked) {
    const wouldWin = blocked.would_side === args.result;
    plain = `${settledText} At minute ${rep.minute} the model saw ${pct(rep.would_edge)} net edge on ${rep.would_side}, but the signal was blocked (${rep.reason ?? rep.gate ?? "gate"}). ${wouldWin ? "That trade would have won — a missed opportunity." : "That trade would have lost — the block was correct."}`;
  } else {
    plain = `${settledText} At minute ${rep.minute} the model leaned ${call} with P(up) ${pct(p)}, which was ${right ? "correct" : "wrong"}. No signal was issued because ${rep.reason ?? "the edge gate was not met"}.`;
  }

  const f = (rep.features ?? {}) as StoredFeatures;
  const contrib = f.contrib ?? null;
  const officialSign = args.officialDirection === "UP" ? 1 : -1;
  let featureText = "No calibrated model was active, so feature contributions are unavailable (baseline Φ(z) only).";
  if (contrib && contrib.length) {
    const ranked = contrib.map((c, j) => ({ name: FEATURE_NAMES[j] ?? `x${j}`, c })).sort((a, b) => Math.abs(b.c) - Math.abs(a.c)).slice(0, 3);
    featureText = ranked
      .map((r) => `${r.name} ${r.c >= 0 ? "+" : ""}${r.c.toFixed(2)} logit (${Math.sign(r.c) === officialSign ? "helped" : "misled"})`)
      .join("; ");
  }
  const first = scored[0]!;
  const firstF = (first.features ?? {}) as StoredFeatures;
  const lastF = (scored[scored.length - 1]!.features ?? {}) as StoredFeatures;
  const volShift = firstF.sigma && lastF.sigma ? (lastF.sigma / firstF.sigma - 1) * 100 : null;
  const technical = [
    `Checkpoint m${rep.minute}: calibrated P(up) ${pct(rep.p_up_calibrated)} vs baseline Φ(z) ${pct(rep.p_up_baseline)} · z ${f.z?.toFixed(2) ?? "n/a"} · YES ${cents(rep.yes_ask)} / NO ${cents(rep.no_ask)} · model ${rep.model_version}.`,
    `Top contributions: ${featureText}.`,
    `Volatility ${volShift == null ? "change n/a" : `${volShift >= 0 ? "rose" : "fell"} ${Math.abs(volShift).toFixed(0)}% across the window`} (regime ${rep.regime_vol ?? "unknown"}); liquidity regime ${rep.regime_liq ?? "unknown"}, volume ratio ${f.volratio?.toFixed(2) ?? "n/a"}.`,
    `Outcome class: ${rep.outcome_class ?? "unclassified"}.`,
  ].join(" ");

  const outcome = rep.outcome_class ?? "Unclassified";
  const n = args.similarCount(outcome, rep.regime_vol);
  const verb = kind === "win" ? "won" : kind === "loss" ? "lost" : kind === "blocked" ? "blocked" : right ? "called right" : "called wrong";
  return {
    kind,
    outcome_class: rep.outcome_class,
    title: `${args.asset} ${when} ET · ${outcome} · ${verb}`,
    plain,
    technical,
    sample_note: samplePhrase(n),
    details: { minute: rep.minute, p_up_calibrated: rep.p_up_calibrated, p_up_baseline: rep.p_up_baseline, would_edge: rep.would_edge, would_side: rep.would_side, contrib, similar: n },
    model_version: rep.model_version,
  };
}
