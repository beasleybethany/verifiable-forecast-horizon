// Pure post-settlement outcome classification (one primary class per checkpoint).
import type { Direction } from "./forecast";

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

/**
 * - Missed / evidence-less checkpoint → Failed Confirmation
 * - Signal that won → Correct UP/DOWN; lost but another checkpoint in the same window had a winning edge ≥ min → Early/Late Entry; else False Signal
 * - Blocked by a gate while edge ≥ min → Missed Opportunity (would have won) or Valid NO SIGNAL (would have lost)
 * - Otherwise the directional call is graded → Correct/Incorrect UP/DOWN
 */
export function classifyOutcome(row: ClassifiableRow, result: "YES" | "NO", officialDirection: Direction, siblings: ClassifiableRow[], minEdge = 0.05): OutcomeClass {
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
