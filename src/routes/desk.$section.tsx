import { createFileRoute, notFound } from "@tanstack/react-router";
import { ResearchDesk } from "@/components/desk/ResearchDesk";
import { isDeskSection, WORKSPACES } from "@/lib/desk/workspaces";

export const Route = createFileRoute("/desk/$section")({
  beforeLoad: ({ params }) => { if (!isDeskSection(params.section)) throw notFound(); },
  head: ({ params }) => ({ meta: [{ title: (WORKSPACES.find(w => w.id === params.section)?.label ?? "Research") + " — Horizon Observatory" }] }),
  component: WorkspacePage,
});
function WorkspacePage() {
  const { section } = Route.useParams();
  if (!isDeskSection(section)) throw notFound();
  return <ResearchDesk section={section} />;
}
