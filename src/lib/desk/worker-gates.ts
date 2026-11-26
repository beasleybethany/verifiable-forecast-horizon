export interface WorkerAlertGate {
  checkpointOk: boolean;
  settlementOk: boolean;
  ingestionOk: boolean;
  auditOk: boolean;
  trainingRefreshOk: boolean;
  marketLoadComplete: boolean;
  marketCount: number;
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
