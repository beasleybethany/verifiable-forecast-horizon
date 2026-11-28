import type { ForecastConfig } from "./forecast";

function minutesSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Keep public methodology copy synchronized with the actual research config. */
export function researchRulesLabel(config: Pick<ForecastConfig, "minEdge" | "targetMinSec" | "targetMaxSec">): string {
  return `Minimum net edge: ${(config.minEdge * 100).toFixed(2).replace(/\.?0+$/, "")} percentage points. Target window: ${minutesSeconds(config.targetMinSec)}–${minutesSeconds(config.targetMaxSec)} remaining.`;
}
