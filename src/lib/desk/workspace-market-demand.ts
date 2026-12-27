import type { Workspace } from "./workspaces";

/** Historical pages have their own recorded evidence; live data is needed there
 * only while the user has explicitly enabled in-page alerts or audio. */
export function needsLiveMarketData(section: Workspace, browserAlerts: boolean, chime: boolean): boolean {
  if (browserAlerts || chime) return true;
  return section !== "track-record" && section !== "evidence-archive" && section !== "ai-research-assistant" && section !== "methodology";
}

/** Only these views show one asset; preserve all-asset notification coverage. */
export function focusSelectedAsset(section: Workspace, browserAlerts: boolean, chime: boolean): boolean {
  return !browserAlerts && !chime && (section === "home" || section === "prediction-engine");
}
