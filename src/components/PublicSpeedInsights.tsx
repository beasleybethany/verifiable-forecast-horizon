import { useRouterState } from "@tanstack/react-router";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { useEffect, useState } from "react";
import { isPublicSpeedInsightsPage, sanitizePublicSpeedInsight } from "@/lib/public-speed-insights";

function beforeSend<T extends { url: string; route?: string }>(event: T): T | null {
  return sanitizePublicSpeedInsight(event, window.location.origin, window.location.pathname);
}

export function PublicSpeedInsights() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  if (!isPublicSpeedInsightsPage(origin, pathname)) return null;
  return <SpeedInsights route={pathname} beforeSend={beforeSend} softNavs={false} debug={false} />;
}
