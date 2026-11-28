// Research qualification only. This module cannot enable or execute orders.
export const MIN_PAPER_POSITIONS = 300;
export const MIN_OBSERVATION_DAYS = 60;
const DAY_MS = 86_400_000;
const MAX_HEALTH_AGE_MS = 120_000;
export type PaperReadinessEvidence = {
  asOf: number;
  observationStart: number;
  observationEnd: number;
  distinctSettledPositions: number;
  netPnlCents: number;
  // Lower bound from a documented dependence-aware out-of-sample evaluation.
  lowerBoundNetReturn: number;
  modelBrier: number;
  baselineBrier: number;
  modelValidated: boolean;
  completePaperEvidence: boolean;
  ingestionHealthy: boolean;
  settlementsHealthy: boolean;
  reconciliationVerified: boolean;
  reconciliationDiscrepancies: number;
  unresolvedIntegrityErrors: number;
};
export type Check = { name: string; passed: boolean };
function finite(n: unknown): n is number { return typeof n === "number" && Number.isFinite(n); }
function nonnegativeInteger(n: unknown): n is number { return finite(n) && Number.isSafeInteger(n) && n >= 0; }
function probability(n: unknown): n is number { return finite(n) && n >= 0 && n <= 1; }
/** Pure evaluation of research evidence, not authorization. All inputs must come
 * from independently verified server records in any future integration.
 * Missing or stale evidence cannot qualify; a pass is not permission to trade.
 */
export function assessPaperReadiness(e: Partial<PaperReadinessEvidence> | null, now: number): {
  checks: Check[];
  paperQualified: boolean;
  executionEnabled: false;
} {
  const asOf=e?.asOf, start=e?.observationStart, end=e?.observationEnd;
  const fresh=nonnegativeInteger(now)&&nonnegativeInteger(asOf)&&asOf<=now&&now-asOf<=MAX_HEALTH_AGE_MS;
  const duration=fresh&&nonnegativeInteger(start)&&nonnegativeInteger(end)&&start<=end&&end<=asOf&&end-start>=MIN_OBSERVATION_DAYS*DAY_MS;
  const count=e?.distinctSettledPositions;
  const net=e?.netPnlCents, lower=e?.lowerBoundNetReturn, model=e?.modelBrier, baseline=e?.baselineBrier;
  const checks: Check[]=[
    {name:"Fresh evidence",passed:fresh},
    {name:"Complete verified paper history",passed:e?.completePaperEvidence===true},
    {name:"Distinct settled positions",passed:nonnegativeInteger(count)&&count>=MIN_PAPER_POSITIONS},
    {name:"Observation period",passed:duration},
    {name:"Positive net results and uncertainty bound",passed:finite(net)&&Number.isSafeInteger(net)&&net>0&&finite(lower)&&lower>0},
    {name:"Validated model and improved out-of-sample Brier",passed:e?.modelValidated===true&&probability(model)&&probability(baseline)&&model<baseline},
    {name:"Healthy ingestion",passed:fresh&&e?.ingestionHealthy===true},
    {name:"Healthy official settlement",passed:fresh&&e?.settlementsHealthy===true},
    {name:"Reconciliation with no discrepancies",passed:fresh&&e?.reconciliationVerified===true&&e?.reconciliationDiscrepancies===0},
    {name:"No unresolved integrity errors",passed:fresh&&e?.unresolvedIntegrityErrors===0},
  ];
  return {checks,paperQualified:checks.every(c=>c.passed),executionEnabled:false};
}
