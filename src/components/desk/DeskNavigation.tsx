import { Link } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { WORKSPACES, type Workspace } from "@/lib/desk/workspaces";
import { Orbit, LayoutDashboard, ChartCandlestick, BrainCircuit, Timer, ChartNoAxesCombined, FlaskConical, Calculator, Archive, Activity, MessageSquare, Bell, BookOpen, Settings, Shield } from "lucide-react";

const icons = [LayoutDashboard, ChartCandlestick, BrainCircuit, Timer, ChartNoAxesCombined, FlaskConical, Calculator, Archive, Activity, MessageSquare, Bell, BookOpen, Settings, Shield];
const primary: readonly Workspace[] = ["home", "markets", "prediction-engine", "research-laboratory"];
const shortLabels = { home: "Home", markets: "Markets", "prediction-engine": "Forecasts", "research-laboratory": "Research" } as const;

export function DeskNavigation({ active }: { active: Workspace }) {
  const itemLink = (item: typeof WORKSPACES[number], compact = false) => {
    const Icon = icons[WORKSPACES.indexOf(item)] ?? Orbit;
    const label = compact && item.id in shortLabels ? shortLabels[item.id as keyof typeof shortLabels] : item.label;
    const children = <><Icon size={17} aria-hidden="true"/><span>{label}</span></>;
    const props = {
      className: "workspace-link",
      "aria-current": active === item.id ? "page" as const : undefined,
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
      },
    };
    if (item.id === "home") return <Link key={item.id} to="/" {...props}>{children}</Link>;
    if (item.id === "methodology") return <Link key={item.id} to="/methodology" {...props}>{children}</Link>;
    return <Link key={item.id} to="/desk/$section" params={{ section: item.id }} {...props}>{children}</Link>;
  };
  return <aside className="workspace-sidebar">
    <div className="workspace-brand"><Orbit size={27} aria-hidden="true"/><div><strong>HORIZON</strong><span>OBSERVATORY</span></div></div>
    <nav className="workspace-desktop-nav" aria-label="Research workspaces">
      {WORKSPACES.map(item => itemLink(item))}
    </nav>
    <nav className="workspace-mobile-nav" aria-label="Mobile research navigation">
      {WORKSPACES.filter(item => primary.includes(item.id)).map(item => itemLink(item,true))}
      <details className="workspace-more"><summary>More</summary><div className="workspace-more-menu">{WORKSPACES.filter(item => !primary.includes(item.id)).map(item => itemLink(item))}</div></details>
    </nav>
    <p className="workspace-disclosure">Read-only research · no real orders</p>
  </aside>;
}
