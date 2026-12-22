const productionOrigin = "https://verifiable-forecast-horizon-five.vercel.app";

// New routes are excluded until specifically reviewed. No account, owner,
// settings, manual practice, AI, or diagnostics screens are instrumented.
const publicPaths = new Set([
  "/",
  "/methodology",
  "/desk/markets",
  "/desk/prediction-engine",
  "/desk/minute-intelligence",
  "/desk/track-record",
  "/desk/evidence-archive",
]);

export function isPublicSpeedInsightsPage(origin: string, pathname: string): boolean {
  return origin === productionOrigin && publicPaths.has(pathname);
}

export function sanitizePublicSpeedInsight<T extends { url: string; route?: string }>(
  event: T,
  currentOrigin: string,
  currentPath: string,
): T | null {
  if (!isPublicSpeedInsightsPage(currentOrigin, currentPath)) return null;
  try {
    const url = new URL(event.url);
    if (url.username || url.password || !isPublicSpeedInsightsPage(url.origin, url.pathname)) {
      return null;
    }
    return { ...event, url: url.origin + url.pathname, route: url.pathname };
  } catch {
    return null;
  }
}
