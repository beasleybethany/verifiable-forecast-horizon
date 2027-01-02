import { createFileRoute, notFound } from "@tanstack/react-router";
import { workspaceSeo } from "@/lib/desk/seo";
import { ResearchDesk } from "@/components/desk/ResearchDesk";
import { parseResultsAsset } from "@/lib/desk/results-scope";
import { isDeskSection, WORKSPACES } from "@/lib/desk/workspaces";

export const Route = createFileRoute("/desk/$section")({
  validateSearch: (search: Record<string, unknown>): { asset?: string; ticker?: string } => {
    const asset = parseResultsAsset(search["asset"]);
    const ticker = typeof search["ticker"] === "string" && /^[a-z0-9-]{1,90}$/i.test(search["ticker"]) ? search["ticker"] : undefined;
    return { ...(asset ? {asset} : {}), ...(ticker ? {ticker} : {}) };
  },
  beforeLoad: ({ params }) => { if (!isDeskSection(params.section)) throw notFound(); },
  head: ({ params }) => {
    const label = WORKSPACES.find(w => w.id === params.section)?.label ?? "Research";
    const baseTitle = label + " — Horizon Observatory";
    const isMinute = params.section === "minute-intelligence";
    const title = isMinute ? "Minute Intelligence — Kalshi Crypto Checkpoints | Horizon Observatory" : baseTitle;
    const description = isMinute
      ? "Recorded forecast checkpoints, capture times, and official outcomes for BTC, ETH, SOL, XRP and DOGE Kalshi markets. Read-only paper research, scored against settlement."
      : "Explore " + label.toLowerCase() + " for Kalshi market research, evidence, and settlement-scored results.";
    if (!isDeskSection(params.section)) return {meta:[{name:"robots",content:"noindex, nofollow"}]};
    const seo=workspaceSeo(params.section);
    return { links:seo.links, meta: [
      ...seo.meta,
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
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!isDeskSection(section)) throw notFound();
  return <ResearchDesk section={section} resultAsset={section === "track-record" ? search.asset ?? null : null}
    onResultAsset={asset => void navigate({ to: "/desk/$section", params: { section:"track-record" }, search: asset ? {asset} : {} })}
    evidenceTicker={section === "evidence-archive" ? search.ticker ?? "" : ""}
    onEvidenceTicker={ticker => void navigate({ to: "/desk/$section", params: { section:"evidence-archive" }, search: ticker ? {ticker} : {}, replace: true })} />;
}
