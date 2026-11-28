import { describe, expect, it } from "vitest";
import { normalizeRevision, readBuildRevision } from "./build-revision";
const sha="6016ac9a213f95bbeab6be4dddc41967d12f78b6";
describe("build revision metadata",()=>{
  it("reports only a full clean Git checkout SHA",()=>{
    expect(readBuildRevision(args=>args[0]==="rev-parse"?sha+"\n":"")).toBe(sha);
    expect(readBuildRevision(args=>args[0]==="rev-parse"?sha:" M src/routes/index.tsx")).toBe("unavailable");
    expect(normalizeRevision(sha.slice(0,7))).toBe("unavailable");
    expect(normalizeRevision("not a revision")).toBe("unavailable");
  });
  it("does not manufacture a revision when Git metadata is inaccessible",()=>{
    expect(readBuildRevision(()=>{throw Error("no git checkout");})).toBe("unavailable");
  });
});
