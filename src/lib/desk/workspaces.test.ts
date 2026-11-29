import { describe, expect, it } from "vitest";
import { WORKSPACES, isDeskSection, workspacePath } from "./workspaces";
describe("research workspace navigation", () => {
  it("has exactly fourteen unique destinations", () => {
    expect(WORKSPACES).toHaveLength(14);
    expect(new Set(WORKSPACES.map(x => workspacePath(x.id))).size).toBe(14);
  });
  it("validates only dedicated desk sections and rejects arbitrary URLs", () => {
    for (const item of WORKSPACES) expect(isDeskSection(item.id)).toBe(item.id !== "home" && item.id !== "methodology");
    for (const value of ["", "../owner-administration", "https://example.com", "api/worker", "MARKETS"]) expect(isDeskSection(value)).toBe(false);
  });
  it("keeps the canonical home and methodology URLs", () => {
    expect(workspacePath("home")).toBe("/");
    expect(workspacePath("methodology")).toBe("/methodology");
    expect(workspacePath("markets")).toBe("/desk/markets");
  });
});
