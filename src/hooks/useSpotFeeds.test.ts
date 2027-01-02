import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { startResilientSocket } from "@/lib/desk/resilient-socket";
import { createElement } from "react";
import { normalize } from "@/lib/desk/normalizeFeed";
import { IndicatorsCard } from "@/components/desk/Panels";
import { getAsset } from "@/lib/desk/assets";
import { useSpotFeeds } from "./useSpotFeeds";
vi.mock("@/lib/desk/resilient-socket",()=>({startResilientSocket:vi.fn()}));
afterEach(()=>{cleanup();vi.useRealTimers();vi.clearAllMocks();});
describe("passive page exchange subscriptions",()=>{
  it("does not open any sockets while inactive and disconnects every exchange on pause",()=>{
    const stop=vi.fn();vi.mocked(startResilientSocket).mockReturnValue(stop);
    const {result,rerender}=renderHook(({enabled})=>useSpotFeeds({},enabled),{initialProps:{enabled:false}});
    expect(startResilientSocket).not.toHaveBeenCalled();
    expect(result.current.feeds).toEqual([]);
    rerender({enabled:true});
    expect(startResilientSocket).toHaveBeenCalledTimes(3);
    rerender({enabled:false});
    expect(stop).toHaveBeenCalledTimes(3);
    expect(result.current.views).toEqual({});
    expect(result.current.feeds).toEqual([]);
    rerender({enabled:true});
    expect(startResilientSocket).toHaveBeenCalledTimes(6);
  });
});

it("keeps each source-specific trade once and expires old deduplication keys with the rolling window",()=>{
  vi.useFakeTimers();
  const start=Date.UTC(2026,11,30,12);
  vi.setSystemTime(start);
  vi.mocked(startResilientSocket).mockReturnValue(vi.fn());
  const {result}=renderHook(()=>useSpotFeeds({}));
  const [cb,kraken]=vi.mocked(startResilientSocket).mock.calls.map(([opts])=>opts);
  const event=(data: unknown)=>({data:JSON.stringify(data)}) as MessageEvent;
  const coinbase=(time:number,id:unknown=123)=>event({type:"match",product_id:"BTC-USD",trade_id:id,price:"100",size:"3",side:"sell",time:new Date(time).toISOString()});
  const k=event({channel:"trade",type:"update",data:[{symbol:"BTC/USD",trade_id:123,price:100,qty:1,side:"sell",timestamp:new Date(start).toISOString()}]});
  act(()=>{
    expect(cb!.onMessage(coinbase(start))).toBe(true);
    expect(cb!.onMessage(coinbase(start))).toBe(false);
    expect(kraken!.onMessage(k)).toBe(true);
    expect(kraken!.onMessage(k)).toBe(false);
    expect(cb!.onMessage(coinbase(start,null))).toBe(false);
    vi.advanceTimersByTime(500);
  });
  expect(result.current.views.BTC?.flow).toEqual({buyQty:3,sellQty:1,imbalance:.5});
  act(()=>vi.advanceTimersByTime(60000));
  expect(result.current.views.BTC?.flow).toEqual({buyQty:0,sellQty:0,imbalance:null});
  act(()=>{
    expect(cb!.onMessage(coinbase(Date.now()))).toBe(true);
    vi.advanceTimersByTime(500);
  });
  expect(result.current.views.BTC?.flow.buyQty).toBe(3);
});

it("ignores malformed identifiers and individual invalid Kraken rows without discarding valid ones",()=>{
  const map={"BTC/USD":"BTC"};
  const good={symbol:"BTC/USD",trade_id:19,price:100,qty:1,side:"buy",timestamp:"2026-12-31T01:03:00Z"};
  expect(normalize("kraken",{channel:"trade",type:"update",data:[null,{...good,trade_id:undefined},good]},map)).toEqual([
    expect.objectContaining({id:"19",source:"kraken",symbol:"BTC",price:100,qty:1,side:"buy"}),
  ]);
  expect(normalize("coinbase",{type:"match",product_id:"BTC-USD",trade_id:NaN},{"BTC-USD":"BTC"})).toEqual([]);
  expect(normalize("bitstamp",{event:"trade",channel:"live_trades_btcusd",data:{id:null}},{btcusd:"BTC"})).toEqual([]);
});

it("shows actual trade-volume share rather than labeling the signed imbalance as a percentage of trades",()=>{
  const spot={median:100,spreadPct:0,feedsLive:2,feedsTotal:3,sources:[],healthy:true,ema9:null,ema21:null,settleAvg60:100,flow:{buyQty:82,sellQty:18,imbalance:.64},lastTickAt:Date.now()};
  render(createElement(IndicatorsCard,{asset:getAsset("BTC"),spot,market:undefined,pUp:null}));
  expect(screen.getByText("Buy 82% · Sell 18%")).toBeVisible();
  expect(screen.getByText("Known-side trade volume · 60s")).toBeVisible();
  expect(screen.getByText("60s trade-event avg (not settlement)")).toBeVisible();
});

it("shows no trade-volume share without usable known-side volume",()=>{
  const spot={median:null,spreadPct:null,feedsLive:0,feedsTotal:3,sources:[],healthy:false,ema9:null,ema21:null,settleAvg60:null,flow:{buyQty:0,sellQty:0,imbalance:null},lastTickAt:null};
  render(createElement(IndicatorsCard,{asset:getAsset("BTC"),spot,market:undefined,pUp:null}));
  expect(screen.queryByText(/Buy .*% · Sell/)).not.toBeInTheDocument();
});

it("samples the BTC proxy within the existing three socket connections and resets on visibility or critical disconnect",()=>{
  vi.useFakeTimers();
  const start=Date.UTC(2027,0,2,8);
  vi.setSystemTime(start);
  const visible=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  vi.mocked(startResilientSocket).mockReturnValue(vi.fn());
  const {result}=renderHook(()=>useSpotFeeds({}));
  const [cb,kraken,bitstamp]=vi.mocked(startResilientSocket).mock.calls.map(([opts])=>opts);
  for(let i=0;i<60;i++) act(()=>{
    const timestamp=new Date(Date.now()).toISOString();
    cb!.onMessage({data:JSON.stringify({type:"match",product_id:"BTC-USD",trade_id:i,price:"100",size:"1",side:"sell",time:timestamp})} as MessageEvent);
    kraken!.onMessage({data:JSON.stringify({channel:"trade",type:"update",data:[{symbol:"BTC/USD",trade_id:i,price:100,qty:1,side:"buy",timestamp}]})} as MessageEvent);
    vi.advanceTimersByTime(1000);
  });
  expect(startResilientSocket).toHaveBeenCalledTimes(3);
  expect(result.current.views.BTC?.btcSettlementProxy?.samples).toHaveLength(60);
  act(()=>bitstamp!.onConnection(false,true));
  expect(result.current.views.BTC?.btcSettlementProxy).toMatchObject({samples:expect.any(Array),current:null});
  expect(result.current.views.BTC?.btcSettlementProxy?.samples).toHaveLength(60);
  act(()=>{visible.mockReturnValue("hidden");document.dispatchEvent(new Event("visibilitychange"));vi.advanceTimersByTime(1000);});
  expect(result.current.views.BTC?.btcSettlementProxy).toMatchObject({samples:[],current:null});
  act(()=>{visible.mockReturnValue("visible");document.dispatchEvent(new Event("visibilitychange"));vi.advanceTimersByTime(500);});
  expect(result.current.views.BTC?.btcSettlementProxy?.samples.length).toBeLessThan(60);
  act(()=>cb!.onConnection(false,true));
  expect(result.current.views.BTC?.btcSettlementProxy).toMatchObject({samples:[],current:null});
  visible.mockRestore();
});
