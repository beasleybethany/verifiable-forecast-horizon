export type CheckpointCaptureIssue = {
  missed: boolean;
  gate: "missed" | "feed" | "validation";
  reason: string;
};

/**
 * Keep scheduler misses separate from evidence/model availability failures.
 * A checkpoint captured inside its grace period is not a scheduler miss.
 */
export function classifyCheckpointCapture(
  missed: boolean,
  evidenceAvailable: boolean,
  guardsAvailable: boolean,
): CheckpointCaptureIssue | null {
  if (missed) {
    return {
      missed: true,
      gate: "missed",
      reason: "Checkpoint missed: no capture within 5s grace",
    };
  }
  if (!evidenceAvailable) {
    return {
      missed: false,
      gate: "feed",
      reason: "Spot evidence unavailable at checkpoint",
    };
  }
  if (!guardsAvailable) {
    return {
      missed: false,
      gate: "validation",
      reason: "Model guards unavailable at checkpoint",
    };
  }
  return null;
}
