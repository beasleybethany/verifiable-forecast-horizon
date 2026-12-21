export const WORKSPACES = [
  { id: "home", label: "Command Center", description: "Live overview and market intelligence" },
  { id: "markets", label: "Live Markets", description: "Contracts, prices and market context" },
  { id: "prediction-engine", label: "Prediction Engine", description: "Forecasts and decision explanations" },
  { id: "minute-intelligence", label: "Minute Intelligence", description: "Scheduled checks, capture times, and official outcomes" },
  { id: "track-record", label: "Track Record", description: "Recorded performance and coverage" },
  { id: "research-laboratory", label: "Research Laboratory", description: "Model evidence and validation" },
  { id: "paper-trading-ev", label: "Paper Trading & EV", description: "Hypothetical estimates and recorded paper research" },
  { id: "evidence-archive", label: "Evidence Archive", description: "Public settlement evidence" },
  { id: "system-health", label: "System Health", description: "Feeds, worker status and incidents" },
  { id: "ai-research-assistant", label: "AI Research Assistant", description: "Evidence-grounded research explanations" },
  { id: "alerts-notifications", label: "Alerts & Notifications", description: "Browser alerts, audio and Telegram" },
  { id: "methodology", label: "Methodology", description: "Research rules and limitations" },
  { id: "settings", label: "Settings", description: "Local accessibility and display preferences" },
  { id: "owner-administration", label: "Owner Administration", description: "Restricted research controls" },
] as const;
export type Workspace = typeof WORKSPACES[number]["id"];
export type DeskSection = Exclude<Workspace, "home" | "methodology">;
export function isDeskSection(value: string): value is DeskSection {
  return value !== "home" && value !== "methodology" && WORKSPACES.some(item => item.id === value);
}
export function workspacePath(id: Workspace): string {
  return id === "home" ? "/" : id === "methodology" ? "/methodology" : "/desk/" + id;
}
