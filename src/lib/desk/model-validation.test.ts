import { describe, expect, it } from "vitest";
import { FEATURE_NAMES, FEATURE_VERSION } from "./features";
import { fitIsotonic, isValidModelParams, scoreValidatedModel, type ModelParams } from "./model";

const d = FEATURE_NAMES.length;
const valid: ModelParams = {
  featureVersion: FEATURE_VERSION, featureNames: [...FEATURE_NAMES],
  mean: Array(d).fill(0), std: Array(d).fill(1), w: Array(d).fill(0), b: 0,
  iso: { x: [0, 1], y: [0, 1] }, regime: { sigma: [0, 1], vol30: [0, 1] },
};

describe("persisted model validation", () => {
  it("accepts only the complete current feature contract", () => {
    expect(isValidModelParams(valid)).toBe(true);
    expect(scoreValidatedModel(valid, Array(d).fill(0))?.p).toBe(0.5);
  });
  it.each([
    null, {}, { ...valid, featureVersion: "old" }, { ...valid, featureNames: undefined },
    { ...valid, featureNames: [...FEATURE_NAMES].reverse() }, { ...valid, mean: [0] },
    { ...valid, mean: Array(d).fill(NaN) }, { ...valid, w: Array(d).fill(Infinity) },
    { ...valid, std: Array(d).fill(0) }, { ...valid, std: Array(d).fill(-1) },
    { ...valid, b: "0" }, { ...valid, b: Infinity }, { ...valid, iso: null },
    { ...valid, iso: { x: [], y: [] } }, { ...valid, iso: { x: [0, 1], y: [0] } },
    { ...valid, iso: { x: [0.5, 0.5], y: [0, 1] } },
    { ...valid, iso: { x: [0, 1], y: [1, 0] } }, { ...valid, iso: { x: [-1, 1], y: [0, 1] } },
    { ...valid, iso: { x: [0, 1], y: [0, 2] } }, { ...valid, regime: null },
    { ...valid, regime: { sigma: [1, 0], vol30: [0, 1] } },
    { ...valid, regime: { sigma: [0, 1], vol30: [0, Infinity] } },
  ])("rejects malformed model %#", (bad) => {
    expect(isValidModelParams(bad)).toBe(false);
    expect(scoreValidatedModel(bad, Array(d).fill(0))).toBeNull();
  });
  it("rejects finite inputs whose derived logit overflows", () => {
    expect(scoreValidatedModel({ ...valid, w: Array(d).fill(Number.MAX_VALUE) }, Array(d).fill(2))).toBeNull();
    expect(scoreValidatedModel(valid, Array(d).fill(NaN))).toBeNull();
  });
  it("groups tied calibration scores before isotonic fitting", () => {
    const iso = fitIsotonic([0.2, 0.2, 0.8], [1, 0, 1]);
    expect(iso).toEqual({ x: [0.2, 0.8], y: [0.5, 1] });
    expect(isValidModelParams({ ...valid, iso })).toBe(true);
  });
});
