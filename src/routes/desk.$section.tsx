import { createFileRoute, notFound } from "@tanstack/react-router";
import { ResearchDesk } from "@/components/desk/ResearchDesk";
import { isDeskSection, WORKSPACES } from "@/lib/desk/workspaces";

export const Route = createFileRoute("/desk/$section")({
  beforeLoad: ({ params }) => { if (!isDeskSection(params.section)) throw notFound(); },
  head: ({ params }) => {
    const label = WORKSPACES.find(w => w.id === params.section)?.label ?? "Research";
    const baseTitle = label + " — Horizon Observatory";
    const isMinute = params.section === "minute-intelligence";
    const title = isMinute ? "Minute Intelligence — Kalshi Crypto Checkpoints | Horizon Observatory" : baseTitle;
    const description = isMinute
      ? "Recorded forecast checkpoints, capture times, and official outcomes for BTC, ETH, SOL, XRP and DOGE Kalshi markets. Read-only paper research, scored against settlement."
      : "Explore " + label.toLowerCase() + " for Kalshi market research, evidence, and settlement-scored results.";
    return { meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] };
  },
  component: WorkspacePage,
});
function WorkspacePage() {
  const { section } = Route.useParams();
  if (!isDeskSection(section)) throw notFound();
  return <ResearchDesk section={section} />;
}
