export interface CheckpointCoverage {
  ok: boolean;
  insufficient: boolean;
  missed: number;
  total: number;
  minimum: number;
}

/** Missing checkpoint rows are unknown coverage, never a healthy result. */
export function checkpointCoverage(missed: number, total: number, minimum = 8, maxMissRate = 0.25): CheckpointCoverage {
  const safeMissed = Number.isFinite(missed) ? Math.max(0, Math.floor(missed)) : 0;
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const safeMinimum = Number.isFinite(minimum) ? Math.max(1, Math.floor(minimum)) : 8;
  const safeMaxMissRate = Number.isFinite(maxMissRate) ? Math.min(1, Math.max(0, maxMissRate)) : 0.25;
  const insufficient = safeTotal < safeMinimum;
  return {
    ok: !insufficient && safeMissed / safeTotal <= safeMaxMissRate,
    insufficient,
    missed: safeMissed,
    total: safeTotal,
    minimum: safeMinimum,
  };
}
