export type ResearchPreferences = {
  spoken: boolean;
  quietHours: boolean;
  reducedMotion: boolean;
  density: "minimal" | "balanced" | "expert";
};

export const DEFAULT_PREFERENCES: ResearchPreferences = {
  spoken: false, quietHours: false, reducedMotion: false, density: "expert",
};
export const ACCESSIBLE_PRESET: ResearchPreferences = {
  spoken: true, quietHours: true, reducedMotion: true, density: "expert",
};

export function parseResearchPreferences(raw: string | null): ResearchPreferences {
  try {
    const v = JSON.parse(raw ?? "null");
    if (!v || typeof v !== "object") return { ...DEFAULT_PREFERENCES };
    return {
      spoken: v.spoken === true,
      quietHours: v.quietHours === true,
      reducedMotion: v.reducedMotion === true,
      density: v.density === "minimal" || v.density === "balanced" ? v.density : "expert",
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

// Central Time quiet hours, including daylight-saving changes. Invalid time
// is treated as quiet rather than accidentally permitting a notification.
export function isResearchQuietTime(now: number): boolean {
  if (!Number.isFinite(now) || now <= 0) return true;
  try {
    const hour = Number(new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23",
    }).format(new Date(now)));
    return !Number.isInteger(hour) || hour < 7 || hour >= 22;
  } catch {
    return true;
  }
}
