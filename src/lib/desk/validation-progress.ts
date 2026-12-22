import { MODEL_CONFIG } from "./model";

export function validationProgressLabels(recordedSamples: number | null | undefined) {
  const hasSamples = typeof recordedSamples === "number" && Number.isSafeInteger(recordedSamples) && recordedSamples >= 0;
  return {
    samples: `${hasSamples ? recordedSamples : "Unknown"} / ${MODEL_CONFIG.minSamples}`,
    windows: `Unknown / ${MODEL_CONFIG.minWindows}`,
    foldsRequired: MODEL_CONFIG.folds,
    // A historical run is not a count of today's eligible training inputs.
    historical: hasSamples,
  };
}
