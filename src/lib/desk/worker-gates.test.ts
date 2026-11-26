import { describe, expect, it } from "vitest";
import {
  hasBlockingFailedChecks,
  hasFailedChecks,
  shouldDispatchWorkerAlerts,
  type WorkerAlertGate,
} from "./worker-gates";

const healthy: WorkerAlertGate = {
  checkpointOk: true,
  settlementOk: true,
  ingestionOk: true,
  auditOk: true,
  trainingRefreshOk: true,
  marketLoadComplete: true,
  marketCount: 5,
};

describe("scheduled worker alert gate", () => {
  it("allows evaluation only when every prerequisite is healthy", () => {
    expect(shouldDispatchWorkerAlerts(healthy)).toBe(true);
  });

  it.each([
    "checkpointOk",
    "settlementOk",
    "ingestionOk",
    "auditOk",
    "trainingRefreshOk",
    "marketLoadComplete",
  ] as const)("fails closed when %s is false", (key) => {
    expect(shouldDispatchWorkerAlerts({ ...healthy, [key]: false })).toBe(false);
  });

  it("fails closed when no markets were loaded", () => {
    expect(shouldDispatchWorkerAlerts({ ...healthy, marketCount: 0 })).toBe(false);
  });
});

describe("worker stage check handling", () => {
  it("detects any failed ingestion check", () => {
    expect(hasFailedChecks([{ ok: true }, { ok: false }])).toBe(true);
    expect(hasFailedChecks([{ ok: true }, { ok: true }])).toBe(false);
  });

  it("blocks on failed checks explicitly marked as blocking", () => {
    expect(hasBlockingFailedChecks([{ ok: false, blocks: true }])).toBe(true);
    expect(hasBlockingFailedChecks([{ ok: false, blocks: false }])).toBe(false);
    expect(hasBlockingFailedChecks([{ ok: true, blocks: true }])).toBe(false);
  });
});
