export type Density = "minimal" | "balanced" | "expert";
export type DeskTheme = "system" | "paper" | "night";
export type ExperiencePreferences = { sound: boolean; spoken: boolean; quiet: boolean; reducedMotion: boolean; density: Density; theme: DeskTheme };
export const DEFAULT_PREFERENCES: ExperiencePreferences = { sound: false, spoken: false, quiet: true, reducedMotion: false, density: "balanced", theme: "night" };
export const EXPERT_PREFERENCES: ExperiencePreferences = { sound: true, spoken: true, quiet: true, reducedMotion: true, density: "expert", theme: "night" };

export function parsePreferences(raw: string | null): ExperiencePreferences {
  try {
    const p = raw ? JSON.parse(raw) : null;
    if (!p || typeof p !== "object") return { ...DEFAULT_PREFERENCES };
    return {
      sound: typeof p.sound === "boolean" ? p.sound : DEFAULT_PREFERENCES.sound,
      spoken: typeof p.spoken === "boolean" ? p.spoken : DEFAULT_PREFERENCES.spoken,
      quiet: typeof p.quiet === "boolean" ? p.quiet : DEFAULT_PREFERENCES.quiet,
      reducedMotion: typeof p.reducedMotion === "boolean" ? p.reducedMotion : DEFAULT_PREFERENCES.reducedMotion,
      theme: p.theme === "paper" || p.theme === "night" || p.theme === "system" ? p.theme : "night",
      density: p.density === "minimal" || p.density === "balanced" || p.density === "expert" ? p.density : DEFAULT_PREFERENCES.density,
    };
  } catch { return { ...DEFAULT_PREFERENCES }; }
}

export function isQuietTime(now: number): boolean {
  if (!Number.isFinite(now)) return true;
  try {
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(new Date(now)));
    return !Number.isFinite(hour) || hour >= 22 || hour < 7;
  } catch { return true; }
}

export function researchSummary(asset: string, probability: number | null, validated: boolean): string {
  if (probability == null || !Number.isFinite(probability) || probability < 0 || probability > 1) return asset + ". Estimated YES probability unavailable. For research only.";
  return asset + ". Estimated YES probability " + (probability * 100).toFixed(1) + " percent. " + (validated ? "Model marked validated; future accuracy is uncertain." : "Model not validated.") + " For research only.";
}
