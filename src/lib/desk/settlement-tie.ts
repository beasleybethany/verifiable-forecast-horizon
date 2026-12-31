// Numerical proximity only. The settlement worker keeps unequal values within
// this reporting-precision band ungraded. Exact reported equality has a
// deterministic outcome under verified inclusive/strict contract rules.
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
