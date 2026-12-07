import { afterEach, describe, expect, it, vi } from "vitest";
const get = vi.hoisted(()=>vi.fn());
vi.mock("../kalshi.server",()=>({kalshiGet:get,sha256Hex:vi.fn()}));
const start=Date.UTC(2026,11,7,13,30);
describe("expanded crypto read-only coverage",()=>{
  afterEach(()=>{vi.useRealTimers();vi.resetModules();get.mockReset();});
  it("returns only current unambiguous verified official markets and isolates failures",async()=>{
    vi.useFakeTimers();vi.setSystemTime(start+1000);
    get.mockImplementation(async(path:string)=>{
      if(path.includes("KXBNB15M"))throw new Error("provider unavailable");
      const series=/series_ticker=([^&]+)/.exec(path)![1]!;
      const m={ticker:series+"-TEST",market_type:"binary",strike_type:"greater_or_equal",status:"active",open_time:new Date(start).toISOString(),close_time:new Date(start+900000).toISOString(),rules_primary:"If the index is at least the target then the market resolves to Yes.",floor_strike:100,yes_ask_dollars:"0.55",no_ask_dollars:"0.46"};
      return {body:{markets:series==="KXNEAR15M"?[m,m]:[m]}};
    });
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    const rows=await loadExpandedMarkets();
    expect(rows.map(r=>[r.asset,r.status])).toEqual([["ZEC","observed"],["HYPE","observed"],["BNB","unavailable"],["NEAR","unverified"]]);
    expect(rows[0]).toMatchObject({reference:100,yesAsk:0.55,observedAt:start+1000});
    expect(rows[2]?.yesAsk).toBeNull();
    await loadExpandedMarkets();expect(get).toHaveBeenCalledTimes(4);
  });
});
