import { MARKS } from "./forecast";

export const PAPER_ENTRY_MINUTE = 11;

// The paper check is scheduled *within* minute 11, not at the exact
// forecast checkpoint. Leave five seconds before the minute boundary;
// forecast() still enforces the unchanged 3:00–5:30 decision window.
export function captureGraceMs(paperDecision: boolean): number {
  return paperDecision ? 55_000 : 5_000;
}

export function paperSchedule(at: number) {
  const minute = new Date(at).getUTCMinutes() % 15;
  return {
    capture: minute === PAPER_ENTRY_MINUTE || MARKS.some(mark => mark === minute),
    settle: minute % 5 === 0,
    favorite: minute === PAPER_ENTRY_MINUTE,
  };
}


export type PreciseTimingRejection = {
  reason: "invalid_target" | "noncanonical_mark" | "invalid_clock" | "too_early" | "grace_expired";
  targetAt: number | null;
  observedAt: number | null;
  ageMs: number | null;
  graceMs: number;
};

// One classification drives both the existing five-second eligibility check
// and the bounded diagnostics; never widen the original capture window.
export function preciseCheckpointRejection(target: number, now: number): PreciseTimingRejection | null {
  const validTarget = Number.isSafeInteger(target) && target >= 0;
  const validClock = Number.isFinite(now);
  const graceMs = captureGraceMs(false);
  const age = validTarget && validClock ? now - target : NaN;
  const reason = !validTarget || target % 60_000 !== 0 ? "invalid_target"
    : !MARKS.some(mark => mark === new Date(target).getUTCMinutes() % 15) ? "noncanonical_mark"
    : !validClock ? "invalid_clock"
    : now < target ? "too_early"
    : age > graceMs ? "grace_expired" : null;
  return reason === null ? null : {
    reason, targetAt: validTarget ? target : null, observedAt: validClock ? now : null,
    ageMs: Number.isFinite(age) ? age : null, graceMs,
  };
}

// Only permit a real checkpoint boundary, within its original five-second grace.
export function isPreciseCheckpointRequest(target: number, now: number) {
  return preciseCheckpointRejection(target, now) === null;
}
