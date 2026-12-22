import { SITE_COPY } from "./site-copy";
export const WORKSPACES = [
  { id: "home", ...SITE_COPY.workspaces["home"] },
  { id: "markets", ...SITE_COPY.workspaces["markets"] },
  { id: "prediction-engine", ...SITE_COPY.workspaces["prediction-engine"] },
  { id: "minute-intelligence", ...SITE_COPY.workspaces["minute-intelligence"] },
  { id: "track-record", ...SITE_COPY.workspaces["track-record"] },
  { id: "research-laboratory", ...SITE_COPY.workspaces["research-laboratory"] },
  { id: "paper-trading-ev", ...SITE_COPY.workspaces["paper-trading-ev"] },
  { id: "evidence-archive", ...SITE_COPY.workspaces["evidence-archive"] },
  { id: "system-health", ...SITE_COPY.workspaces["system-health"] },
  { id: "ai-research-assistant", ...SITE_COPY.workspaces["ai-research-assistant"] },
  { id: "alerts-notifications", ...SITE_COPY.workspaces["alerts-notifications"] },
  { id: "methodology", ...SITE_COPY.workspaces["methodology"] },
  { id: "settings", ...SITE_COPY.workspaces["settings"] },
  { id: "owner-administration", ...SITE_COPY.workspaces["owner-administration"] },
] as const;
export type Workspace = typeof WORKSPACES[number]["id"];
export type DeskSection = Exclude<Workspace, "home" | "methodology">;
export function isDeskSection(value: string): value is DeskSection {
  return value !== "home" && value !== "methodology" && WORKSPACES.some(item => item.id === value);
}
export function workspacePath(id: Workspace): string {
  return id === "home" ? "/" : id === "methodology" ? "/methodology" : "/desk/" + id;
}
