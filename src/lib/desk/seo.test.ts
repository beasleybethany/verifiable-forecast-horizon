import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WORKSPACES, workspacePath } from "./workspaces";
import { canonicalWorkspace, indexableWorkspaces, workspaceSeo } from "./seo";

describe("Horizon canonical indexing policy", () => {
  it("uses only the canonical Render host and excludes query/fragment variants", () => {
    for (const {id} of WORKSPACES) {
      expect(canonicalWorkspace(id)).toBe("https://horizon-observatory.onrender.com" + workspacePath(id));
      expect(workspaceSeo(id).links).toEqual([{rel:"canonical",href:canonicalWorkspace(id)}]);
      expect(workspaceSeo(id).meta).toContainEqual({property:"og:url",content:canonicalWorkspace(id)});
    }
  });
  it("keeps administrative and personalized shells out of discovery", () => {
    for (const id of ["owner-administration","ai-research-assistant","alerts-notifications","settings","paper-trading-ev"] as const) {
      expect(workspaceSeo(id).meta).toContainEqual({name:"robots",content:"noindex, nofollow"});
      expect(indexableWorkspaces()).not.toContain(id);
    }
    expect(indexableWorkspaces()).toContain("home");
    expect(indexableWorkspaces()).toContain("methodology");
    expect(workspaceSeo("home").meta).not.toContainEqual({name:"robots",content:"noindex, nofollow"});
  });
  it("publishes exactly the intended public canonical pages in its sitemap", () => {
    const xml=readFileSync("public/sitemap.xml","utf8");
    const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);
    expect(urls).toEqual(indexableWorkspaces().map(canonicalWorkspace));
    expect(readFileSync("public/robots.txt","utf8")).toContain("Sitemap: https://horizon-observatory.onrender.com/sitemap.xml");
  });
});
