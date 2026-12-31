import { afterEach, describe, expect, it, vi } from "vitest";
const get = vi.hoisted(()=>vi.fn());
const cooldown = vi.hoisted(()=>vi.fn(()=>0));
vi.mock("../kalshi.server",()=>({kalshiGet:get,assertPublicAvailable:vi.fn(),kalshiPublicCooldownMs:cooldown,sha256Hex:vi.fn()}));
const start=Date.UTC(2026,11,7,13,30);
describe("expanded crypto read-only coverage",()=>{
  afterEach(()=>{vi.useRealTimers();vi.resetModules();get.mockReset();cooldown.mockReset();cooldown.mockReturnValue(0);});
  it("returns only current unambiguous verified official markets and isolates failures",async()=>{
    vi.useFakeTimers();vi.setSystemTime(start+12_000);
    get.mockImplementation(async(path:string)=>{
      if(path.includes("KXBNB15M"))throw new Error("provider unavailable");
      const series=/series_ticker=([^&]+)/.exec(path)![1]!;
      const m={ticker:series+"-TEST",market_type:"binary",strike_type:"greater_or_equal",status:"active",open_time:new Date(start).toISOString(),close_time:new Date(start+900000).toISOString(),rules_primary:"If the index is at least the target then the market resolves to Yes.",floor_strike:100,yes_ask_dollars:"0.55",no_ask_dollars:"0.46"};
      return {body:{markets:series==="KXNEAR15M"?[m,m]:[m]}};
    });
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    const pending=loadExpandedMarkets();
    await vi.advanceTimersByTimeAsync(1500);
    const rows=await pending;
    expect(rows.map(r=>[r.asset,r.status])).toEqual([["ZEC","observed"],["HYPE","observed"],["BNB","unavailable"],["NEAR","unverified"]]);
    expect(rows[0]).toMatchObject({reference:100,yesAsk:0.55,observedAt:start+12_000});
    expect(rows[2]?.yesAsk).toBeNull();
    await loadExpandedMarkets();expect(get).toHaveBeenCalledTimes(4);
  });
});

it("sheds all optional reads during primary checkpoints and cooldown",async()=>{
  vi.useFakeTimers();vi.setSystemTime(start+11*60000);
  const {loadExpandedMarkets}=await import("./expanded-coverage.server");
  expect((await loadExpandedMarkets()).every(r=>r.status==="paused")).toBe(true);
  vi.setSystemTime(start+13*60000+12_000);
  cooldown.mockReturnValue(30_000);
  expect((await loadExpandedMarkets()).every(r=>r.status==="paused")).toBe(true);
  expect(get).not.toHaveBeenCalled();
  vi.useRealTimers();vi.resetModules();cooldown.mockReset();cooldown.mockReturnValue(0);
});
it("stops launching remaining optional reads after a 429",async()=>{
  vi.resetModules();vi.useFakeTimers();vi.setSystemTime(start+12_000);
  cooldown.mockReturnValue(0);
  get.mockImplementationOnce(async()=>{cooldown.mockReturnValue(30_000);throw Error("429");});
  const {loadExpandedMarkets}=await import("./expanded-coverage.server");
  expect((await loadExpandedMarkets()).map(r=>r.status)).toEqual(["unavailable","paused","paused","paused"]);
  expect(get).toHaveBeenCalledTimes(1);
  vi.useRealTimers();vi.resetModules();get.mockReset();cooldown.mockReset();cooldown.mockReturnValue(0);
});

it("limits new coverage groups to a shared read budget without scheduling extra work",async()=>{
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(start+12_000);
  get.mockImplementation(async()=>({body:{markets:[]}}));
  try {
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    const firstRead=loadExpandedMarkets("crypto");
    await vi.advanceTimersByTimeAsync(1500);
    const first=await firstRead;
    expect(first.map(r=>[r.series,r.status])).toEqual([
      ["KXADA15M","no-current"],["KXBCH15M","no-current"],["KXTON15M","no-current"],
    ]);
    expect(get).toHaveBeenCalledTimes(3);
    const paused=await loadExpandedMarkets("metals");
    expect(paused.every(r=>r.status==="paused"&&r.ticker===null)).toBe(true);
    expect(get).toHaveBeenCalledTimes(3);
    vi.setSystemTime(start+29_000);
    const metalsRead=loadExpandedMarkets("metals");
    await vi.advanceTimersByTimeAsync(1500);
    const metals=await metalsRead;
    expect(metals.map(r=>r.series)).toEqual(["KXCOPPER15M","KXPLATINUM15M","KXPALLADIUM15M"]);
    expect(get).toHaveBeenCalledTimes(6);
    vi.setSystemTime(start+44_000);
    const commoditiesRead=loadExpandedMarkets("commodities");
    await vi.advanceTimersByTimeAsync(1500);
    expect((await commoditiesRead).map(r=>r.series)).toEqual(["KXNATGAS15M","KXBRENT15M","KXCOFFEE15M"]);
    expect(get).toHaveBeenCalledTimes(9);
  } finally {vi.useRealTimers();vi.resetModules();get.mockReset();}
});

describe("optional read timing isolation",()=>{
  afterEach(()=>{
    vi.useRealTimers(); vi.restoreAllMocks(); vi.resetModules();
    get.mockReset(); cooldown.mockReset(); cooldown.mockReturnValue(0);
  });

  it("sheds requests at worker boundaries and throughout checkpoint protection",async()=>{
    vi.resetModules(); vi.useFakeTimers();
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    for (const offset of [0,9_999,60_000,2*60_000+59_999,3*60_000,10*60_000,10*60_000+59_999,14*60_000+40_000,15*60_000]) {
      vi.setSystemTime(start+offset);
      const rows=await loadExpandedMarkets("crypto");
      expect(rows.every(r=>r.status==="paused"&&r.yesAsk===null&&r.noAsk===null)).toBe(true);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("paces successive optional reads and coalesces simultaneous clicks without extra requests",async()=>{
    vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(start+10_000);
    vi.spyOn(Math,"random").mockReturnValue(0.5);
    const calls:number[]=[];
    get.mockImplementation(async()=>{calls.push(Date.now());return {body:{markets:[]}};});
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    const first=loadExpandedMarkets("crypto");
    const same=loadExpandedMarkets("crypto");
    expect((await loadExpandedMarkets("metals")).every(r=>r.status==="paused")).toBe(true);
    await vi.advanceTimersByTimeAsync(299);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toEqual([start+10_000,start+10_300,start+10_600]);
    expect(await first).toEqual(await same);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("checks the clock after staggering and never queues a shed rollover request",async()=>{
    vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(start+14*60_000+39_900);
    vi.spyOn(Math,"random").mockReturnValue(0);
    get.mockResolvedValue({body:{markets:[]}});
    const {loadExpandedMarkets}=await import("./expanded-coverage.server");
    const pending=loadExpandedMarkets("crypto");
    await vi.advanceTimersByTimeAsync(500);
    expect((await pending).map(r=>r.status)).toEqual(["no-current","paused","paused"]);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
