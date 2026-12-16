// Pure post-settlement outcome classification (one primary class per checkpoint).
import { MIN_NET_EDGE, type Direction } from "./forecast";

export const OUTCOME_CLASSES = [
  "Correct UP", "Incorrect UP", "Correct DOWN", "Incorrect DOWN", "Missed Opportunity",
  "False Signal", "Valid NO SIGNAL", "Early/Late Entry", "Failed Confirmation",
] as const;
export type OutcomeClass = (typeof OUTCOME_CLASSES)[number];

export interface ClassifiableRow {
  id: string;
  missed: boolean;
  signal: string;
  direction: string | null;
  side: string | null;
  would_side: string | null;
  would_edge: number | null;
}

const isEnter = (s: string) => s.startsWith("ENTER") || s.startsWith("BUY");
const opp = (d: Direction): Direction => (d === "UP" ? "DOWN" : "UP");

/** Realized one-contract paper outcome after every recorded entry cost. */
export function realizedPaperPnl(input: {
  side: string;
  result: "YES" | "NO";
  entryPrice: number;
  fees: number;
  slippageAllowance: number | null;
}): number | null {
  const { side, result, entryPrice, fees, slippageAllowance } = input;
  if ((side !== "YES" && side !== "NO") || ![entryPrice, fees].every(Number.isFinite) || slippageAllowance === null || !Number.isFinite(slippageAllowance)) return null;
  if (entryPrice <= 0 || entryPrice >= 1 || fees < 0 || slippageAllowance < 0) return null;
  const cost = entryPrice + fees + slippageAllowance;
  if (cost > 1) return null;
  return side === result ? 1 - cost : -cost;
}

/** Legacy pending rows predate the allowance and retain their original zero allowance. */
export function recordedSlippageAllowance(inputs: unknown): number | null {
  if (inputs == null) return 0;
  if (typeof inputs !== "object" || Array.isArray(inputs)) return null;
  const value = (inputs as Record<string, unknown>)["slippageAllowance"];
  if (value === undefined) return 0;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

/**
 * - Missed / evidence-less checkpoint → Failed Confirmation
 * - Signal that won → Correct UP/DOWN; lost but another checkpoint in the same window had a winning edge ≥ min → Early/Late Entry; else False Signal
 * - Blocked by a gate while edge ≥ min → Missed Opportunity (would have won) or Valid NO SIGNAL (would have lost)
 * - Otherwise the directional call is graded → Correct/Incorrect UP/DOWN
 */
export function classifyOutcome(row: ClassifiableRow, result: "YES" | "NO", officialDirection: Direction, siblings: ClassifiableRow[], minEdge = MIN_NET_EDGE): OutcomeClass {
  if (row.missed || !row.direction) return "Failed Confirmation";
  const yesDir: Direction = result === "YES" ? officialDirection : opp(officialDirection);
  if (isEnter(row.signal)) {
    const side = row.side ?? (row.signal.endsWith("YES") ? "YES" : "NO");
    const dir: Direction = side === "YES" ? yesDir : opp(yesDir);
    if (side === result) return dir === "UP" ? "Correct UP" : "Correct DOWN";
    const better = siblings.some((s) => s.id !== row.id && !s.missed && s.would_side === result && (s.would_edge ?? -1) >= minEdge);
    return better ? "Early/Late Entry" : "False Signal";
  }
  if (row.would_side && row.would_edge != null && row.would_edge >= minEdge) {
    return row.would_side === result ? "Missed Opportunity" : "Valid NO SIGNAL";
  }
  const d = row.direction as Direction;
  return d === officialDirection ? (d === "UP" ? "Correct UP" : "Correct DOWN") : d === "UP" ? "Incorrect UP" : "Incorrect DOWN";
}
