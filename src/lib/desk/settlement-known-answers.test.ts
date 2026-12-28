import { beforeEach, describe, expect, it, vi } from "vitest";
import { isStrikeTie } from "./settlement-tie";
import { settlePending } from "./settle.server";
import { kalshiGet, sha256Hex } from "../kalshi.server";
import type { Admin } from "./server/admin";

vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn(), sha256Hex: vi.fn() }));

const strike = 71.1452;
const ticker = "KXSOL15M-26NOV280100-00";
const now = Date.UTC(2026, 10, 28, 7);
describe("SOL four-decimal settlement known answers: existing policy only", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [71.1452, true], [71.1453, true], [71.1451, true],
    [71.1498, true], [71.1523, true], [71.1381, true],
    [71.1524, false], [71.1380, false],
  ] as const)("classifies %s against the existing relative tie band as %s", (price, expected) => {
    expect(isStrikeTie(price, strike)).toBe(expected);
  });

  it.each([
    [71.1452, "yes", "1", "settlement_tie"],
    [71.1498, "yes", "1", "settlement_tie"],
    [71.1523, "no", "0", "settlement_tie"],
    [71.1524, "no", "0", "settlement_mismatch"],
    [71.1380, "yes", "1", "settlement_mismatch"],
    [71.1524, "yes", "0", "settlement_mismatch"],
  ] as const)("leaves %s / official %s / payout %s ungraded (%s)", async (price, result, payout, category) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      abortSignal: vi.fn().mockResolvedValue({data:[{ticker}],error:null}),
    };
    const from = vi.fn((table: string) => {
      if (table !== "records") throw new Error("Unexpected write or table: " + table);
      return chain;
    });
    const rpc = vi.fn();
    vi.mocked(kalshiGet).mockResolvedValue({
      body: { markets: [{
        ticker, market_type:"binary", strike_type:"greater_or_equal",
        rules_primary:"If the index is at least the reference, the market resolves to Yes.",
        status:"finalized", result, floor_strike:strike,
        expiration_value:price.toFixed(4), settlement_value_dollars:payout,
      }] },
      url:"https://example.invalid/markets", signed:true,
    } as Awaited<ReturnType<typeof kalshiGet>>);
    const out = await settlePending({from,rpc} as unknown as Admin, now);
    expect(chain.abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(out.settled).toBe(0);
    expect(out.posts).toBe(0);
    expect(out.checks).toHaveLength(1);
    expect(out.checks[0]).toMatchObject({category,ok:false,blocks:category==="settlement_mismatch"});
    expect(rpc).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledTimes(2);
  });
});

describe("fresh settlement lane is not blocked by retained old ties",()=>{
  it("grades a verified current result while leaving the old tie untouched in one provider request",async()=>{
    vi.clearAllMocks();
    const close=now-900000,open=close-900000;
    const recentTicker="KXBTC15M-recent",oldTicker="KXBTC15M-old";
    const date=(v:number)=>new Date(v).toISOString(), hash="a".repeat(64);
    const recent={id:"recent",ticker:recentTicker,asset:"BTC",minute:9,window_start:date(open),window_end:date(close),rules_sha256:hash,reference:100,missed:false,signal:"NO SIGNAL",direction:"UP",p_up_baseline:.51};
    const old={id:"old",ticker:oldTicker,asset:"BTC",minute:9,window_end:date(now-7200000)};
    const responses=[{data:[recent],error:null},{data:[{window_end:old.window_end}],error:null},{data:[old],error:null}];
    const from=vi.fn((table:string)=>{
      const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockImplementation(async()=>responses.shift()),not:vi.fn().mockReturnThis(),insert:vi.fn().mockResolvedValue({error:null}),upsert:vi.fn().mockResolvedValue({error:null})};
      if(table==="records"&&!responses.length)chain.limit.mockResolvedValue({data:[],error:null});
      return chain;
    });
    vi.mocked(sha256Hex).mockResolvedValue(hash);
    const market=(ticker:string,expiration_value:number)=>({ticker,market_type:"binary",strike_type:"greater_or_equal",rules_primary:"If the index is at least the reference, the market resolves to Yes.",status:"finalized",result:"yes",floor_strike:100,expiration_value,settlement_value_dollars:"1",open_time:date(open),close_time:date(close)});
    vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[market(oldTicker,100),market(recentTicker,101)]},url:"https://example.invalid/markets",signed:true} as Awaited<ReturnType<typeof kalshiGet>>);
    const rpc=vi.fn().mockResolvedValue({data:1,error:null});
    const out=await settlePending({from,rpc} as unknown as Admin,now);
    expect(kalshiGet).toHaveBeenCalledTimes(1);
    expect(kalshiGet).toHaveBeenCalledWith("/markets?tickers="+recentTicker+","+oldTicker);
    expect(rpc).toHaveBeenCalledWith("apply_settlements",{p:[expect.objectContaining({id:"recent",official_result:"YES",official_direction:"UP"})]});
    expect(out.settled).toBe(1);
    expect(out.checks.some(c=>c.category==="settlement_tie")).toBe(true);
  });
});
