import { describe, expect, it } from "vitest";
import { MODEL_CONFIG } from "./model";
import { validationProgressLabels } from "./validation-progress";

describe("validation progress", () => {
  it("does not invent current counts when no public run is available", () => {
    expect(validationProgressLabels(null)).toEqual({
      samples: `Unknown / ${MODEL_CONFIG.minSamples}`,
      windows: `Unknown / ${MODEL_CONFIG.minWindows}`,
      foldsRequired: MODEL_CONFIG.folds,
      historical: false,
    });
  });
  it("preserves recorded counts without interpreting samples as windows", () => {
    expect(validationProgressLabels(601)).toMatchObject({
      samples: `601 / ${MODEL_CONFIG.minSamples}`,
      windows: `Unknown / ${MODEL_CONFIG.minWindows}`,
      historical: true,
    });
    expect(validationProgressLabels(0).samples).toBe(`0 / ${MODEL_CONFIG.minSamples}`);
    expect(validationProgressLabels(NaN).historical).toBe(false);
  });
});
