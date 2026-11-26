export interface WorkerAlertGate {
  checkpointOk: boolean;
  settlementOk: boolean;
  ingestionOk: boolean;
  auditOk: boolean;
  trainingRefreshOk: boolean;
  marketLoadComplete: boolean;
  marketCount: number;
}

export function hasFailedChecks(checks: ReadonlyArray<{ ok: boolean }>): boolean {
  return checks.some((check) => !check.ok);
}

export function hasBlockingFailedChecks(checks: ReadonlyArray<{ ok: boolean; blocks?: boolean }>): boolean {
  return checks.some((check) => check.blocks === true && !check.ok);
}

export function shouldDispatchWorkerAlerts(gate: WorkerAlertGate): boolean {
  return gate.checkpointOk &&
    gate.settlementOk &&
    gate.ingestionOk &&
    gate.auditOk &&
    gate.trainingRefreshOk &&
    gate.marketLoadComplete &&
    gate.marketCount > 0;
}
