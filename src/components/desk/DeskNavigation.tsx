import { Link } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { WORKSPACES, type Workspace } from "@/lib/desk/workspaces";
import { Orbit, LayoutDashboard, ChartCandlestick, BrainCircuit, Timer, ChartNoAxesCombined, FlaskConical, Calculator, Archive, Activity, MessageSquare, Bell, BookOpen, Settings, Shield, Ellipsis } from "lucide-react";

const icons = [LayoutDashboard, ChartCandlestick, BrainCircuit, Timer, ChartNoAxesCombined, FlaskConical, Calculator, Archive, Activity, MessageSquare, Bell, BookOpen, Settings, Shield];
const primary = [
  { id: "home", label: "Forecast" },
  { id: "track-record", label: "Results" },
  { id: "markets", label: "Markets" },
] as const;
const researchGroups = [
  { label: "Markets & evidence", ids: ["prediction-engine", "minute-intelligence", "evidence-archive", "methodology"] },
  { label: "Research tools", ids: ["paper-trading-ev", "research-laboratory", "ai-research-assistant"] },
  { label: "Site & settings", ids: ["system-health", "alerts-notifications", "settings"] },
] as const satisfies readonly { label: string; ids: readonly Workspace[] }[];
const workspace = (id: Workspace) => WORKSPACES.find(item => item.id === id)!;

export function DeskNavigation({ active }: { active: Workspace }) {
  const itemLink = (item: typeof WORKSPACES[number], label: string = item.label) => {
    const Icon = icons[WORKSPACES.indexOf(item)] ?? Orbit;
    const children = <><Icon size={17} aria-hidden="true"/><span>{label}</span></>;
    const props = {
      className: "workspace-link",
      "aria-current": active === item.id ? "page" as const : undefined,
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const menu = event.currentTarget.closest("details");
        if (menu?.open) {
          menu.open = false;
          menu.querySelector("summary")?.focus();
        }
      },
    };
    if (item.id === "home") return <Link key={item.id} to="/" {...props}>{children}</Link>;
    if (item.id === "methodology") return <Link key={item.id} to="/methodology" {...props}>{children}</Link>;
    return <Link key={item.id} to="/desk/$section" params={{ section: item.id }} {...props}>{children}</Link>;
  };
  const menu = (style: "desktop" | "mobile") => (
      <details className={`workspace-more workspace-more--${style}`} data-current={researchGroups.some(group => group.ids.some(id => id === active))} onKeyDown={event => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}>
        <summary><Ellipsis size={17} aria-hidden="true" /><span>More</span></summary>
        <div className="workspace-more-menu">
          {researchGroups.map(group => <div key={group.label} className="workspace-more-group">
            <p>{group.label}</p>
            {group.ids.map(id => itemLink(workspace(id), id === "prediction-engine" ? "Forecast details" : id === "paper-trading-ev" ? "Manual Practice" : undefined))}
          </div>)}
        </div>
      </details>
  );
  return <aside className="workspace-sidebar">
    <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-background focus:p-3 focus:text-foreground focus:outline-2" onClick={() => {
      const main = document.getElementById("workspace-main");
      if (main) {
        main.tabIndex = -1;
        main.focus({preventScroll: true});
      }
    }}>Skip to main content</a>
    <div className="workspace-brand"><Orbit size={27} aria-hidden="true"/><div><strong>HORIZON</strong><span>OBSERVATORY</span></div></div>
    <nav className="workspace-desktop-nav" aria-label="Research workspaces">
      {primary.map(item => itemLink(workspace(item.id), item.label))}
      {menu("desktop")}
    </nav>
    <nav className="workspace-mobile-nav" aria-label="Mobile research navigation">
      {primary.map(item => itemLink(workspace(item.id), item.label))}
      {menu("mobile")}
    </nav>
    <p className="workspace-disclosure">Read-only research · no real orders</p>
  </aside>;
}
