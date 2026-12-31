import { beforeEach, describe, expect, it, vi } from "vitest";
import { isStrikeTie } from "./settlement-tie";
import { settlePending } from "./settle.server";
import { kalshiGet, sha256Hex } from "../kalshi.server";
import type { Admin } from "./server/admin";

vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn(), sha256Hex: vi.fn() }));

const strike = 71.1452;
const ticker = "KXSOL15M-26NOV280100-00";
const now = Date.UTC(2026, 10, 28, 7);
describe("SOL four-decimal settlement known answers", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [71.1452, true], [71.1453, true], [71.1451, true],
    [71.1498, true], [71.1523, true], [71.1381, true],
    [71.1524, false], [71.1380, false],
  ] as const)("classifies %s against the existing relative tie band as %s", (price, expected) => {
    expect(isStrikeTie(price, strike)).toBe(expected);
  });

  it.each([
    [71.1452, "no", "0", "settlement_mismatch"],
    [71.1452, "yes", "0", "settlement_mismatch"],
    [71.1452, "yes", "", "settlement_mismatch"],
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
    vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[market(oldTicker,100.0001),market(recentTicker,101)]},url:"https://example.invalid/markets",signed:true} as Awaited<ReturnType<typeof kalshiGet>>);
    const rpc=vi.fn().mockResolvedValue({data:1,error:null});
    const out=await settlePending({from,rpc} as unknown as Admin,now);
    expect(kalshiGet).toHaveBeenCalledTimes(1);
    expect(kalshiGet).toHaveBeenCalledWith("/markets?tickers="+recentTicker+","+oldTicker);
    expect(rpc).toHaveBeenCalledWith("apply_settlements",{p:[expect.objectContaining({id:"recent",official_result:"YES",official_direction:"UP"})]});
    expect(out.settled).toBe(1);
    expect(out.checks.some(c=>c.category==="settlement_tie")).toBe(true);
  });
});


describe("exact finalized strike equality", () => {
  beforeEach(() => vi.clearAllMocks());
  const date = (v: number) => new Date(v).toISOString();
  const close = now - 900_000, open = close - 900_000;
  const hash = "b".repeat(64);

  function fixture(asset: string, target: number, options: {
    result?: string;
    payout?: string;
    strikeType?: string;
    rule?: string;
    status?: string;
    captureHash?: string;
  } = {}) {
    const ticker = asset === "XRP" ? "KXXRP15M-26DEC310045-45" : `KX${asset}15M-exact`;
    const common = { ticker, asset, window_start: date(open), window_end: date(close), rules_sha256: options.captureHash ?? hash, reference: target, signal: "NO SIGNAL", direction: "UP", model_version: "baseline-gauss" };
    const forecast = { ...common, id: "forecast", minute: 3, missed: false, p_up_baseline: 0.6 };
    const missed = { ...common, id: "missed", minute: 6, missed: true, direction: null, p_up_baseline: null, p_up_calibrated: null };
    const responses = [{ data: [forecast, missed], error: null }, { data: [], error: null }];
    const from = vi.fn((table: string) => {
      const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockImplementation(async () => responses.shift()), not: vi.fn().mockReturnThis(), insert: vi.fn().mockResolvedValue({ error: null }), upsert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "records" && !responses.length) chain.limit.mockResolvedValue({ data: [], error: null });
      return chain;
    });
    const rpc = vi.fn().mockResolvedValue({ data: 2, error: null });
    vi.mocked(sha256Hex).mockResolvedValue(hash);
    vi.mocked(kalshiGet).mockResolvedValue({
      body: { markets: [{
        ticker, market_type: "binary", strike_type: options.strikeType ?? "greater_or_equal",
        rules_primary: options.rule ?? "If the index is at least the reference, the market resolves to Yes.",
        status: options.status ?? "finalized", result: options.result === undefined ? "yes" : options.result,
        floor_strike: target, expiration_value: String(target), settlement_value_dollars: options.payout ?? "1.0000",
        open_time: date(open), close_time: date(close),
      }] }, url: "https://example.invalid/markets", signed: true,
    } as Awaited<ReturnType<typeof kalshiGet>>);
    return { admin: { from, rpc } as unknown as Admin, rpc };
  }

  it.each([["BTC", 48832.95], ["ETH", 1547.87], ["SOL", 59.2797], ["XRP", 0.7659], ["DOGE", 0.047387]] as const)(
    "grades an inclusive exact tie for %s with genuine finalized YES and leaves capture data untouched", async (asset, target) => {
      const { admin, rpc } = fixture(asset, target);
      const out = await settlePending(admin, now);
      expect(out.settled).toBe(2);
      expect(out.checks.find(c => c.category === "settlement_mismatch")).toMatchObject({ ok: true });
      expect(out.checks.filter(c => c.category === "settlement_provenance" && c.ok)).toHaveLength(2);
      expect(out.checks.some(c => c.category === "settlement_tie")).toBe(false);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith("apply_settlements", { p: [
        { id: "forecast", official_result: "YES", official_direction: "UP", settled_at: date(now), net_pnl: null, outcome_class: "Correct UP" },
        { id: "missed", official_result: "YES", official_direction: "UP", settled_at: date(now), net_pnl: null, outcome_class: "Failed Confirmation" },
      ] });
    },
  );

  it("accepts exact NO only under a verified strict less-than mapping and corroborating payout", async () => {
    const { admin, rpc } = fixture("XRP", 0.7659, { strikeType: "less", rule: "If the index is below the reference, the market resolves to Yes.", result: "no", payout: "0.0000" });
    const out = await settlePending(admin, now);
    expect(out.settled).toBe(2);
    expect(rpc).toHaveBeenCalledWith("apply_settlements", { p: [expect.objectContaining({ official_result: "NO", official_direction: "UP" }), expect.objectContaining({ official_result: "NO", official_direction: "UP" })] });
  });

  it.each([
    { result: "" },
    { result: "unknown" },
    { status: "active" },
    { rule: "Unverified rule wording." },
    { captureHash: "c".repeat(64) },
    { strikeType: "less", rule: "If the index is below the reference, the market resolves to Yes." },
  ])("does not grade unverified or contradictory exact equality (%j)", async (options) => {
    const { admin, rpc } = fixture("XRP", 0.7659, options);
    const out = await settlePending(admin, now);
    expect(out.settled).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});

it("makes both capped settlement lanes deterministic across equal close times",async()=>{
  vi.clearAllMocks();
  const recentOrder=vi.fn().mockReturnThis(),oldestOrder=vi.fn().mockReturnThis(),historicalOrder=vi.fn().mockReturnThis();
  const historicClose=new Date(now-7200000).toISOString();
  const chain=(order:ReturnType<typeof vi.fn>,data:unknown[])=>({select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),order,limit:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockResolvedValue({data,error:null})});
  const calls=[chain(recentOrder,[{ticker:"KXBTC15M-recent"},{ticker:"KXBTC15M-recent"}]),chain(oldestOrder,[{window_end:historicClose}]),chain(historicalOrder,[{ticker:"KXSOL15M-history"}])];
  const from=vi.fn(()=>calls.shift());
  vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[]},url:"https://example.invalid/markets",signed:false} as Awaited<ReturnType<typeof kalshiGet>>);
  const rpc=vi.fn();
  await settlePending({from,rpc} as unknown as Admin,now);
  expect(recentOrder.mock.calls).toEqual([["window_end",{ascending:false}],["ticker",{ascending:true}],["minute",{ascending:true}],["id",{ascending:true}]]);
  expect(historicalOrder.mock.calls).toEqual([["window_end",{ascending:true}],["ticker",{ascending:true}],["minute",{ascending:true}],["id",{ascending:true}]]);
  expect(kalshiGet).toHaveBeenCalledOnce();
  expect(kalshiGet).toHaveBeenCalledWith("/markets?tickers=KXBTC15M-recent,KXSOL15M-history");
  expect(rpc).not.toHaveBeenCalled();
});

describe("prospective DOGE exact target settlement",()=>{
 const date=(v:number)=>new Date(v).toISOString(), close=now-900000,open=close-900000;
 const hash="a".repeat(64), ticker="KXDOGE15M-26DEC311245-45";
 const target={version:1,exact:"0.0460346",units:"460346",decimals:7,source:"CUSTOM_VERIFIED",comparator:"greater_or_equal"} as const;
 function fixture(expiration:string,result:string,payout:string,customFloor="0.0460346"){
  vi.clearAllMocks();
  const common={ticker,asset:"DOGE",window_start:date(open),window_end:date(close),rules_sha256:hash,signal:"NO SIGNAL",direction:null,missed:true,p_up_baseline:null,p_up_calibrated:null};
  const old={...common,id:"legacy",minute:3,reference:0.046034,inputs:null};
  const current={...common,id:"exact",minute:6,reference:0.0460346,inputs:{targetReference:target}};
  const response=[{data:[old,current],error:null},{data:[],error:null}];
  const windowUpsert=vi.fn().mockResolvedValue({error:null});
  const from=vi.fn((table:string)=>{
   const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockImplementation(async()=>response.shift()),not:vi.fn().mockReturnThis(),insert:vi.fn().mockResolvedValue({error:null}),upsert:table==="kalshi_windows"?windowUpsert:vi.fn().mockResolvedValue({error:null})};
   if(table==="records"&&!response.length)chain.limit.mockResolvedValue({data:[],error:null});
   return chain;
  });
  const rpc=vi.fn().mockResolvedValue({data:1,error:null});
  vi.mocked(sha256Hex).mockResolvedValue(hash);
  vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[{
    ticker,market_type:"binary",strike_type:"greater_or_equal",rules_primary:"If the index is at least the reference, the market resolves to Yes.",status:"finalized",
    floor_strike:0.046034,custom_strike:{strike_type:"greater_or_equal",floor_strike:customFloor,round_digits:"7"},yes_sub_title:"Target Price: $0.0460346",
    no_sub_title:"Target price: TBD",expiration_value:expiration,result,settlement_value_dollars:payout,open_time:date(open),close_time:date(close),
  }]},url:"https://example.invalid/markets",signed:true} as Awaited<ReturnType<typeof kalshiGet>>);
  return {admin:{from,rpc} as unknown as Admin,rpc,windowUpsert,old,current};
 }
 it("grades only prospective exact inclusive YES and does not rewrite legacy targets or missed data",async()=>{
  const {admin,rpc,windowUpsert,old,current}=fixture("0.0460346","yes","1.0000");
  const out=await settlePending(admin,now);
  expect(out.settled).toBe(1);
  expect(rpc).toHaveBeenCalledWith("apply_settlements",{p:[expect.objectContaining({id:"exact",official_result:"YES"})]});
  expect(rpc.mock.calls[0]?.[1].p[0]).not.toHaveProperty("reference");
  expect(rpc.mock.calls[0]?.[1].p[0]).not.toHaveProperty("missed");
  expect(windowUpsert.mock.calls[0]?.[1]).toMatchObject({ignoreDuplicates:true});
  expect(old.reference).toBe(0.046034);expect(current.reference).toBe(0.0460346);
  expect(out.checks.some(c=>c.category==="settlement_tie")).toBe(true);
 });
 it("does not grade an unequal near-tie or contradiction between old and true target",async()=>{
  const {admin,rpc}=fixture("0.0460345","no","0.0000");
  expect((await settlePending(admin,now)).settled).toBe(0);
  expect(rpc).not.toHaveBeenCalled();
 });
 it("leaves both cohorts ungraded if official custom target and subtitle conflict",async()=>{
  const {admin,rpc}=fixture("0.0460346","yes","1.0000","0.0460345");
  expect((await settlePending(admin,now)).settled).toBe(0);
  expect(rpc).not.toHaveBeenCalled();
 });
});
