// Compare immutable capture evidence before grading against a finalized market.
export interface CapturedContract {
  ticker: string;
  asset: string;
  rules_sha256: string | null;
  reference: number | null;
  window_start: string;
  window_end: string;
}
export interface FinalContract {
  ticker: string;
  asset: string;
  rulesHash: string;
  strike: number | null;
  openTime: string;
  closeTime: string;
}

export function settlementProvenanceIssue(capture: CapturedContract, final: FinalContract): string | null {
  if (capture.ticker !== final.ticker || capture.asset !== final.asset) return "Contract identity mismatch";
  if (!/^[a-f0-9]{64}$/.test(final.rulesHash) || capture.rules_sha256 !== final.rulesHash) return "Captured rules hash missing or changed";
  if (capture.reference == null || final.strike == null || !Number.isFinite(capture.reference) || !Number.isFinite(final.strike) ||
      capture.reference <= 0 || final.strike <= 0 || capture.reference !== final.strike) return "Captured reference missing or changed";
  const start = Date.parse(capture.window_start), end = Date.parse(capture.window_end);
  const finalStart = Date.parse(final.openTime), finalEnd = Date.parse(final.closeTime);
  if (![start, end, finalStart, finalEnd].every(Number.isFinite) || end <= start || end - start !== 900_000 ||
      start !== finalStart || end !== finalEnd) return "Captured window missing or changed";
  return null;
}
