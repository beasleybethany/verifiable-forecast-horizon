import { describe, expect, it } from "vitest";
import { classifyCheckpointCapture } from "./checkpoint-status";

describe("checkpoint capture status", () => {
  it("marks only an expired capture grace as a missed checkpoint", () => {
    expect(classifyCheckpointCapture(true, false, false)).toEqual({
      missed: true,
      gate: "missed",
      reason: "Checkpoint missed: no capture within 5s grace",
    });
  });

  it("records unavailable spot evidence as a feed failure, not a missed checkpoint", () => {
    expect(classifyCheckpointCapture(false, false, true)).toEqual({
      missed: false,
      gate: "feed",
      reason: "Spot evidence unavailable at checkpoint",
    });
  });

  it("records unavailable model guards as validation failure, not a missed checkpoint", () => {
    expect(classifyCheckpointCapture(false, true, false)).toEqual({
      missed: false,
      gate: "validation",
      reason: "Model guards unavailable at checkpoint",
    });
  });

  it("returns no capture issue when the checkpoint and its prerequisites are available", () => {
    expect(classifyCheckpointCapture(false, true, true)).toBeNull();
  });
});
