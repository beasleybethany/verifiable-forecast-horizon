// Settlement boundary handling: when Kalshi's official index value sits on the
// strike within reporting precision, the winning side is unknowable from the
// evidence, so the window must be left ungraded rather than reported as a
// contradictory settlement.
export const STRIKE_TIE_REL_TOL = 1e-4;
export const STRIKE_TIE_ABS_MIN = 1e-12;

/** True when the index and the strike are indistinguishable at quoted precision. */
export function isStrikeTie(
  expirationValue: number | null,
  strike: number | null,
  relTol: number = STRIKE_TIE_REL_TOL,
): boolean {
  if (expirationValue == null || strike == null) return false;
  if (!Number.isFinite(expirationValue) || !Number.isFinite(strike)) return false;
  if (relTol < 0 || !Number.isFinite(relTol)) return false;
  const band = Math.max(Math.abs(strike) * relTol, STRIKE_TIE_ABS_MIN);
  return Math.abs(expirationValue - strike) <= band;
}
