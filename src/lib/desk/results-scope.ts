import { ASSETS } from "./assets";
import { EXPANDED_SERIES } from "./expanded-coverage";

const resultAssets = new Set<string>([...ASSETS.map(a => a.id), ...EXPANDED_SERIES.map(a => a.asset)]);

export function parseResultsAsset(value: unknown): string | null {
  return typeof value === "string" && resultAssets.has(value) ? value : null;
}
