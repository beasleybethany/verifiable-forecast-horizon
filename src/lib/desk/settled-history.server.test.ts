import { describe, it, expect, vi } from "vitest";
import { getAsset } from "./assets";
import { historyPlan, historicalMarketPath, verifiedHistoricalRows, repairSettledHistory } from "./settled-history.server";
import type { RawMarket } from "./markets.server";
import type { Admin } from "./server/admin";
import { kalshiGet, kalshiPublicCooldownMs } from "../kalshi.server";

vi.mock("../kalshi.server", async (importOriginal) => ({
  ...await importOriginal<typeof import("../kalshi.server")>(),
  kalshiGet: vi.fn(), kalshiPublicCooldownMs: vi.fn(() => 0),
}));
const start = Date.parse("2026-12-27T12:00:00Z");
const end = start + 36 * 3600_000;
const asset = getAsset("BTC");
const market: RawMarket = {ticker:"KXBTC15M-test", status:"finalized", market_type:"binary", strike_type:"greater_or_equal",
  open_time:new Date(start).toISOString(), close_time:new Date(start+900_000).toISOString(),
  floor_strike:100, expiration_value:"100", result:"yes", rules_primary:"If the value is at least the target, then the market resolves to Yes."};
describe("bounded official settlement recovery", () => {
  it("covers each asset and each slice once per cycle and avoids all precise and settlement minutes", () => {
    const t = Date.parse("2026-12-28T12:13:00Z");
    const plans = Array.from({ length: 15 }, (_, i) => historyPlan(t + i*900_000, t+i*900_000+20_000)!);
    expect(new Set(plans.map(p=>p.asset.id)).size).toBe(5);
    for (const id of new Set(plans.map(p=>p.asset.id))) expect(plans.filter(p=>p.asset.id===id)).toHaveLength(3);
    expect(historyPlan(t,t+26_000)).toBeNull();
    expect(historyPlan(t-60_000,t-60_000)).toBeNull();
    expect(historyPlan(t+120_000,t+120_000)).toBeNull();
    expect(historyPlan(t,t+60_000)).toBeNull();
  });
  it("uses compatible close-time filters and does not request order APIs", () => {
    const path = historicalMarketPath(asset,start,end);
    expect(path).toContain("/markets?series_ticker=KXBTC15M");
    expect(path).not.toContain("status=");
    expect(path).toContain("limit=200");
  });
  it("accepts official tie-to-YES and excludes unverified or contradictory rows", async () => {
    const result = await verifiedHistoricalRows([market,{...market,ticker:"KXBTC15M-other",result:"no"},
      {...market,ticker:"KXBTC15M-unknown",rules_primary:"unknown"},
      {...market,ticker:"KXETH15M-test"},{...market,ticker:"KXBTC15M-open",status:"open"},
      {...market,ticker:"KXBTC15M-short",open_time:new Date(start+60_000).toISOString()},
      {...market,ticker:"KXBTC15M-nan",expiration_value:""}],asset,start,end);
    expect(result).toMatchObject({ rejected:6, rows:[{ticker:market.ticker,yes_direction:"UP",result:"yes",strike:100}]});
  });
  it("rejects duplicate final windows and never writes incomplete pages", async () => {
    await expect(verifiedHistoricalRows([market,{...market,ticker:"KXBTC15M-copy"}],asset,start,end)).rejects.toThrow("Duplicate");
    const from = vi.fn();
    const t=Date.parse("2026-12-28T12:13:00Z");
    vi.mocked(kalshiGet).mockResolvedValueOnce({body:{markets:[market],cursor:"more"},signed:false,url:""});
    await expect(repairSettledHistory({from} as unknown as Admin,t,t+1000)).rejects.toThrow("Incomplete");
    expect(from).not.toHaveBeenCalled();
  });
  it("adds only verified new rows without overwriting existing evidence", async () => {
    const t=Date.parse("2026-12-28T12:13:00Z");
    const plan = historyPlan(t,t+1000)!;
    const row = {...market, ticker:plan.asset.series+"-test",
      open_time:new Date(plan.start).toISOString(), close_time:new Date(plan.start+900_000).toISOString()};
    const abortSignal=vi.fn(async()=>({data:[{ticker:row.ticker}],error:null}));
    const select=vi.fn(()=>({abortSignal}));
    const upsert=vi.fn(()=>({select}));
    const from=vi.fn(()=>({upsert}));
    vi.mocked(kalshiGet).mockResolvedValueOnce({body:{markets:[row],cursor:""},signed:false,url:""});
    const clock=vi.spyOn(Date,"now").mockReturnValue(t+1000);
    try {
      expect(await repairSettledHistory({from} as unknown as Admin,t,t+1000)).toMatchObject({status:"complete",inserted:1,verified:1});
      expect(from).toHaveBeenCalledWith("kalshi_windows");
      expect(upsert).toHaveBeenCalledWith([expect.objectContaining({ticker:row.ticker})],{onConflict:"ticker",ignoreDuplicates:true});
    } finally { clock.mockRestore(); }
  });
  it("does not send any provider request during a cooldown", async () => {
    vi.mocked(kalshiGet).mockClear(); vi.mocked(kalshiPublicCooldownMs).mockReturnValueOnce(1000);
    const t=Date.parse("2026-12-28T12:13:00Z");
    expect(await repairSettledHistory({} as Admin,t,t+1000)).toEqual({status:"deferred",inserted:0});
    expect(kalshiGet).not.toHaveBeenCalled();
  });
});
