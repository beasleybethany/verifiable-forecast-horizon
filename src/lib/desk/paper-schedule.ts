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


// Only permit a real checkpoint boundary, within its original five-second grace.
export function isPreciseCheckpointRequest(target: number, now: number) {
  return Number.isSafeInteger(target) && target >= 0 && target % 60_000 === 0 &&
    MARKS.some(mark => mark === new Date(target).getUTCMinutes() % 15) &&
    now >= target && now - target <= captureGraceMs(false);
}
