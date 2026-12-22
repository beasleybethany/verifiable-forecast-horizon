export const WORKSPACES = [
  { id: "home", label: "Home", description: "Live overview and market intelligence" },
  { id: "markets", label: "Live Markets", description: "See current prices, active rounds, quick trend clues" },
  { id: "prediction-engine", label: "How This Guess Works", description: "See how the app makes a forecast and why it waits" },
  { id: "minute-intelligence", label: "Minute-by-Minute Check-Ins", description: "See the app’s guesses at minutes 3, 6, 9, and 12, and whether they were right" },
  { id: "track-record", label: "Past Results", description: "See how well the app’s saved guesses actually did" },
  { id: "research-laboratory", label: "Testing Lab", description: "Check whether the model has enough evidence to trust" },
  { id: "paper-trading-ev", label: "Practice Mode", description: "Hypothetical estimates and recorded paper research" },
  { id: "evidence-archive", label: "History Log", description: "Official settlement records and evidence" },
  { id: "system-health", label: "Is Everything Working?", description: "Check price sources, background checks and delays" },
  { id: "ai-research-assistant", label: "Ask AI", description: "Ask questions about the research and its recorded evidence" },
  { id: "alerts-notifications", label: "Alerts", description: "Browser alerts, audio and Telegram" },
  { id: "methodology", label: "How the App Works", description: "Research rules and limitations" },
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
