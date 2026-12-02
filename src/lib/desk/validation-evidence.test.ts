import { describe, it, expect } from "vitest";
import { projectValidationEvidence } from "./validation-evidence";

describe("stored public validation evidence", () => {
  it("preserves failure and the signed improvement without leaking raw fields", () => {
    const v = projectValidationEvidence({
      ran_at: "2026-11-30T03:40:00Z", passed: false, n_samples: 711, brier_improvement: -0.0534,
      calibration: { model: [{ lo: 0, hi: .4, n: 2, meanP: .12, observed: .5, secret: true },
        { lo: .4, hi: 1, n: 0, meanP: .7, observed: 1 }], eceModel: .1455 },
      folds: [{ fold: 1, nTest: 120, modelBrier: .33, baselineBrier: .15, secret: true }],
      secret: true,
    });
    expect(v).toMatchObject({ passed: false, samples: 711, improvement: -.0534, modelEce: .1455 });
    expect(v?.modelBins).toEqual([{ lo: 0, hi: .4, n: 2, mean: .12, observed: .5 },
      { lo: .4, hi: 1, n: 0, mean: null, observed: null }]);
    expect(v?.folds).toEqual([{ id: 1, samples: 120, modelBrier: .33, baselineBrier: .15 }]);
    expect(JSON.stringify(v)).not.toContain("secret");
  });
  it("rejects malformed evidence instead of manufacturing a pass or a zero score", () => {
    expect(projectValidationEvidence(null)).toBe(null);
    expect(projectValidationEvidence({ ran_at: "bad", passed: true })).toBe(null);
    expect(projectValidationEvidence({ ran_at: "2026-11-30T03:40:00Z", passed: true, model_brier: 2 })?.modelBrier).toBe(null);
  });
});
