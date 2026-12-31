import {afterEach, describe,expect,it,vi} from "vitest";
import type {Admin} from "./server/admin";
const {get,read,MockKalshiError} = vi.hoisted(()=>{class MockKalshiError extends Error { constructor(message:string, public status:number){super(message);} } return {get:vi.fn(),read:vi.fn(),MockKalshiError};});
vi.mock("../kalshi.server",()=>({KalshiError:MockKalshiError,kalshiGet:get,assertPublicAvailable:vi.fn(),sha256Hex:vi.fn(async (s:string)=>s)}));
vi.mock("./markets.server",()=>({readMarkets:read}));
import {captureMarketFavorites,settleMarketFavorites} from "./market-favorite.server";
const open = Date.parse("2026-12-21T15:45:00Z"), at=open+693_000, end=open+900_000;
const iso = (n:number)=>new Date(n).toISOString();
const market = (series:string) => ({ticker:`${series}-WINDOW`,market_type:"binary",status:"active",strike_type:"greater_or_equal",
  floor_strike:123,rules_primary:"If the price is at least 123, the market resolves to Yes.",open_time:iso(open),close_time:iso(end),
  yes_ask_dollars:"0.81",yes_bid_dollars:"0.79",no_ask_dollars:"0.21",no_bid_dollars:"0.19"});
afterEach(()=>{vi.useRealTimers();read.mockReset();get.mockReset()});
describe("benchmark persistence boundaries",()=>{
  it("uses its own ledger, records skip reasons and deduplicates by series/window",async()=>{
    vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(at);
    read.mockImplementation(async (path:string)=>{const series=new URLSearchParams(path.split("?")[1]).get("series_ticker")!;
      return {fetchedAt:at,body:{markets:series==="KXWTI15M"?[]:[market(series)]}}});
    const query={abortSignal:vi.fn(async ()=>({error:null,data:[{side:"YES"},{side:null}]}))};
    const upsert=vi.fn((_rows:unknown,_options:unknown)=>({select:vi.fn(()=>query)}));
    const from=vi.fn((_table:string)=>({upsert}));
    const admin={from} as unknown as Admin;
    expect(await captureMarketFavorites(admin,at)).toEqual({entries:1,skipped:1});
    expect(from.mock.calls).toEqual([["market_favorite_paper"]]);
    expect(upsert).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({series:"KXGOLD15M",side:"YES",ask_units:8100}),
      expect.objectContaining({series:"KXWTI15M",skip_reason:expect.stringContaining("No unique")}),
      expect.objectContaining({series:"KXZEC15M",side:"YES"}),
    ]),{onConflict:"series,window_start",ignoreDuplicates:true});
    expect(upsert.mock.calls[0]?.[0]).toHaveLength(12);
    expect(await captureMarketFavorites(admin,at-60_000)).toEqual({entries:0,skipped:0});
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("settles only a final result matching ticker, window and rule fingerprint",async()=>{
    vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(end+90_000);
    const one=market("KXSILVER15M"), two=market("KXGOLD15M");
    const rule=(m:ReturnType<typeof market>)=>JSON.stringify([m.rules_primary,null,m.strike_type,m.floor_strike]);
    const rows=[one,two].map(m=>({series:m.ticker.split("-")[0],ticker:m.ticker,window_start:m.open_time,window_end:m.close_time,rules_hash:rule(m)}));
    get.mockResolvedValue({body:{markets:[{...one,status:"finalized",result:"no"},{...two,status:"finalized",result:"yes",floor_strike:124}]}});
    const boot={is:()=>boot,not:()=>boot,lt:()=>boot,order:()=>boot,limit:()=>boot,abortSignal:async()=>({data:rows,error:null})};
    const command={eq:()=>command,is:()=>command,select:()=>command,abortSignal:async()=>({data:[{series:"KXSILVER15M"}],error:null})};
    const update=vi.fn((_v:unknown)=>command);
    const from=vi.fn((_table:string)=>({select:()=>boot,update}));
    expect(await settleMarketFavorites({from} as unknown as Admin,Date.now())).toEqual({settled:1});
    expect(update.mock.calls.filter(([data])=>Object.hasOwn(data as object,"official_result"))).toEqual([[{official_result:"NO",settled_at:iso(Date.now())}]]);
    expect(from.mock.calls.every(x=>x[0]==="market_favorite_paper")).toBe(true);
  });
});

it("shares fresh same-window core reads but refreshes stale, future, and mismatched snapshots",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(at);
  read.mockImplementation(async (path:string)=>{
    const series=new URLSearchParams(path.split("?")[1]).get("series_ticker")!;
    return {fetchedAt:at,body:{markets:[market(series)]}};
  });
  const upsert=vi.fn((_rows:unknown,_options:unknown)=>({select:()=>({
    abortSignal:async()=>({error:null,data:[]}),
  })}));
  const admin={from:()=>({upsert})} as unknown as Admin;
  const cache=new Map([
    ["KXBTC15M",{market:market("KXBTC15M"),fetchedAt:at-500}],
    ["KXETH15M",{market:market("KXETH15M"),fetchedAt:at-4001}],
    ["KXSOL15M",{market:market("KXSOL15M"),fetchedAt:at+1}],
    ["KXXRP15M",{market:{...market("KXXRP15M"),open_time:iso(open-900_000)},fetchedAt:at-100}],
    ["KXDOGE15M",{market:market("KXBTC15M"),fetchedAt:at-100}],
  ]);
  await captureMarketFavorites(admin,at,cache);
  expect(read.mock.calls.some(([path])=>path.includes("series_ticker=KXBTC15M&"))).toBe(false);
  for(const series of ["KXETH15M","KXSOL15M","KXXRP15M","KXDOGE15M","KXSILVER15M"]) {
    expect(read.mock.calls.some(([path])=>path.includes(`series_ticker=${series}&`))).toBe(true);
  }
  expect(read).toHaveBeenCalledTimes(11);
  const rows=upsert.mock.calls[0]?.[0];
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({series:"KXBTC15M",quote_at:iso(at-500),captured_at:iso(at),side:"YES"}),
    expect.objectContaining({series:"KXETH15M",quote_at:iso(at),side:"YES"}),
  ]));
});

it("avoids all five repeated core lookups if their quotes are still fresh",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(at);
  read.mockRejectedValue(new MockKalshiError("Kalshi HTTP 429",429));
  const core=["KXBTC15M","KXETH15M","KXSOL15M","KXXRP15M","KXDOGE15M"];
  const snapshots=new Map(core.map(series=>[series,{market:market(series),fetchedAt:at-500}]));
  const upsert=vi.fn((_rows:unknown,_options:unknown)=>({select:()=>({abortSignal:async()=>({error:null,data:[]})})}));
  await captureMarketFavorites({from:()=>({upsert})} as unknown as Admin,at,snapshots);
  expect(read).toHaveBeenCalledTimes(7);
  const rows=upsert.mock.calls[0]?.[0];
  expect(rows).toEqual(expect.arrayContaining(core.map(series=>expect.objectContaining({series,side:"YES",quote_at:iso(at-500)}))));
  expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({series:"KXSILVER15M",skip_reason:"Kalshi HTTP 429 or active rate-limit cooldown"})]));
});

it("records bounded exact categories for benchmark read failures without raw messages or extra reads",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(at);
  read.mockImplementation(async (path:string)=>{
    const series=new URLSearchParams(path.split("?")[1]).get("series_ticker")!;
    if(series==="KXBNB15M")throw new MockKalshiError("synthetic private value",429);
    if(series==="KXNEAR15M")throw new MockKalshiError("synthetic private value",-1);
    if(series==="KXGOLD15M")throw new MockKalshiError("synthetic private value",503);
    if(series==="KXSILVER15M")throw new Error("Kalshi market read timed out");
    if(series==="KXHYPE15M")throw new SyntaxError("synthetic private value");
    if(series==="KXZEC15M")throw new Error("synthetic private value");
    return {fetchedAt:at,body:{markets:[market(series)]}};
  });
  const upsert=vi.fn((_rows:unknown,_options:unknown)=>({select:()=>({abortSignal:async()=>({error:null,data:[]})})}));
  await captureMarketFavorites({from:()=>({upsert})} as unknown as Admin,at);
  expect(read).toHaveBeenCalledTimes(12);
  const written=upsert.mock.calls[0]?.[0];
  expect(written).toEqual(expect.arrayContaining([
    expect.objectContaining({series:"KXBNB15M",skip_reason:"Kalshi HTTP 429 or active rate-limit cooldown"}),
    expect.objectContaining({series:"KXNEAR15M",skip_reason:"Kalshi network unavailable or transport cooldown"}),
    expect.objectContaining({series:"KXGOLD15M",skip_reason:"Kalshi provider HTTP 5xx"}),
    expect.objectContaining({series:"KXSILVER15M",skip_reason:"Kalshi market read timed out"}),
    expect.objectContaining({series:"KXHYPE15M",skip_reason:"Kalshi response parse failed"}),
    expect.objectContaining({series:"KXZEC15M",skip_reason:"Benchmark capture failed: unclassified"}),
  ]));
  expect(JSON.stringify(written)).not.toContain("synthetic private value");
});
