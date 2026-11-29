/** Presentation-only projection. Never changes forecast eligibility or model output. */
export function displayProbability(value: number | null, evidenceCurrent: boolean): number | null {
  return evidenceCurrent && value !== null && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}
export function probabilityLabel(value: number | null): string {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}
