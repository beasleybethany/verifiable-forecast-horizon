import type { Workspace } from "./workspaces";

/** Historical pages have their own recorded evidence; live data is needed there
 * only while the user has explicitly enabled in-page alerts or audio. */
export function needsLiveMarketData(section: Workspace, browserAlerts: boolean, chime: boolean): boolean {
  if (browserAlerts || chime) return true;
  return section !== "track-record" && section !== "evidence-archive" && section !== "ai-research-assistant" && section !== "methodology";
}

/** These views show one selected asset, including their spoken-summary preview.
 * Keep every asset on all-market screens and when notifications/sound are enabled. */
export function focusSelectedAsset(section: Workspace, browserAlerts: boolean, chime: boolean): boolean {
  return !browserAlerts && !chime && (["home", "prediction-engine", "minute-intelligence", "research-laboratory", "paper-trading-ev", "settings", "alerts-notifications"] as readonly Workspace[]).includes(section);
}
