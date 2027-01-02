import { WORKSPACES, workspacePath, type Workspace } from "./workspaces";

const ORIGIN = "https://horizon-observatory.onrender.com";
const NON_INDEXABLE: ReadonlySet<Workspace> = new Set([
  "owner-administration", "ai-research-assistant", "alerts-notifications", "settings", "paper-trading-ev",
]);

/** No user-supplied host, query, asset filter or private fragment becomes a canonical URL. */
export function canonicalWorkspace(id: Workspace): string {
  return ORIGIN + workspacePath(id);
}

export function indexableWorkspaces(): Workspace[] {
  return WORKSPACES.map(workspace=>workspace.id).filter(id=>!NON_INDEXABLE.has(id));
}

/** Search directives are not access controls. Owner enforcement remains server-side. */
export function workspaceSeo(id: Workspace) {
  const href=canonicalWorkspace(id);
  return {
    links:[{rel:"canonical",href}],
    meta:[
      {property:"og:url",content:href},
      ...(NON_INDEXABLE.has(id) ? [{name:"robots",content:"noindex, nofollow"}] : []),
    ],
  };
}
