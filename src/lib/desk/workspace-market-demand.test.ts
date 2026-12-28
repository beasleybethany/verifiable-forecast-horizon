import { describe, expect, it } from "vitest";
import { needsLiveMarketData, focusSelectedAsset } from "./workspace-market-demand";
import { WORKSPACES } from "./workspaces";

describe("live market data demand", () => {
  it("does not fetch market data for passive pages without alerts or sound", () => {
    for (const id of ["track-record", "evidence-archive", "ai-research-assistant", "methodology"] as const)
      expect(needsLiveMarketData(id, false, false)).toBe(false);
  });
  it("preserves browser alerts and sounds on historical pages", () => {
    for (const {id} of WORKSPACES) {
      expect(needsLiveMarketData(id, true, false)).toBe(true);
      expect(needsLiveMarketData(id, false, true)).toBe(true);
    }
  });
  it("always loads live inputs on operational pages", () => {
    for (const id of ["home","markets","prediction-engine","minute-intelligence","paper-trading-ev","system-health","research-laboratory","settings","alerts-notifications","owner-administration"] as const)
      expect(needsLiveMarketData(id,false,false)).toBe(true);
  });
});

it("focuses every single-asset view when all-asset alerts are off",()=>{
  for (const {id} of WORKSPACES) {
    expect(focusSelectedAsset(id,false,false)).toBe(["home","prediction-engine","minute-intelligence","research-laboratory","paper-trading-ev","settings","alerts-notifications"].includes(id));
    expect(focusSelectedAsset(id,true,false)).toBe(false);
    expect(focusSelectedAsset(id,false,true)).toBe(false);
  }
});
