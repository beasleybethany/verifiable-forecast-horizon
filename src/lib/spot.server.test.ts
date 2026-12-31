import { afterEach, describe, expect, it, vi } from "vitest";
import { getAsset } from "./desk/assets";
import { krakenBarsResult, spotFeedList, latestKrakenTrade, serverEvidence, restSpot } from "./spot.server";

describe("server spot-feed freshness", () => {
  const asset = { coinbase: "BTC-USD", krakenRest: "XBTUSD", bitstamp: "btcusd" };

  const now = 100_000;
  it("uses actual exchange event age, not merely response latency", () => {
    const feeds = spotFeedList(asset, [
      { source: "coinbase", price: 65000, latencyMs: 250, eventAt: now-250, receivedAt: now },
      { source: "kraken", price: 65001, latencyMs: 100, eventAt: now-4100, receivedAt: now },
      { source: "bitstamp", price: 64999, latencyMs: 300, eventAt: now-300, receivedAt: now },
    ], now);
    expect(feeds).toEqual([
      { name: "coinbase", ageSec: 0.25, critical: true },
      { name: "kraken", ageSec: 4.1, critical: true },
      { name: "bitstamp", ageSec: 0.3, critical: false },
    ]);
  });

  it("marks a missing critical provider as infinitely old", () => {
    const feeds = spotFeedList(asset, [
      { source: "coinbase", price: 65000, latencyMs: 250, eventAt: now-250, receivedAt: now },
      { source: "bitstamp", price: 64999, latencyMs: 300, eventAt: now-300, receivedAt: now },
    ], now);
    expect(feeds.find((feed) => feed.name === "kraken")).toEqual({
      name: "kraken",
      ageSec: Number.POSITIVE_INFINITY,
      critical: true,
    });
  });
});

describe("Kraken candle capture diagnostics", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("preserves HTTP failure details instead of silently returning empty bars", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const result = await krakenBarsResult({ krakenRest: "XBTUSD" } as never, Date.UTC(2026, 10, 27));
    expect(result.value.bars).toEqual([]);
    expect(result.error).toContain("HTTP 503");
  });

  it("returns no error when Kraken candles are not configured", async () => {
    const result = await krakenBarsResult({ krakenRest: null } as never, Date.UTC(2026, 10, 27));
    expect(result).toEqual({ value: { bars: [], current: null, filled: 0 }, error: null });
  });
});

describe("timestamped trades", () => {
  it("uses the latest Kraken trade, not the cursor or response time", () => {
    expect(latestKrakenTrade({error:[],result:{XXBTZUSD:[["30","1",10],["31","1",12]],last:"123"}})).toEqual({price:31,eventAt:12000});
  });
  it("fails closed when exchange timestamps are absent or in the future", () => {
    const feeds=spotFeedList({coinbase:"BTC-USD",krakenRest:"XBTUSD"},[{source:"coinbase",price:100,latencyMs:1},{source:"kraken",price:100,latencyMs:10,eventAt:1001,receivedAt:1000}],1000);
    expect(feeds.every(f=>f.ageSec===Infinity)).toBe(true);
  });
});

describe("quality score uses actual usable observations", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const now = Date.UTC(2026, 11, 30, 12, 0, 2);
  function providers(ages: number[], barLag = 0) {
    vi.spyOn(Date,"now").mockReturnValue(now);
    const finalBar = Math.floor(now/60000)*60000-60000-barLag;
    const bars = Array.from({length:61},(_,i)=>[(finalBar-(60-i)*60000)/1000,"100","101","99","100","100","1",1]);
    vi.stubGlobal("fetch",vi.fn(async (url: string) => {
      let value: unknown;
      if(url.includes("coinbase")) value = {price:"100",time:new Date(now-ages[0]!).toISOString()};
      else if(url.includes("/Trades")) value = {error:[],result:{pair:[["100","1",(now-ages[1]!)/1000]],last:"1"}};
      else if(url.includes("bitstamp")) value = [{price:"100",date:String((now-ages[2]!)/1000)}];
      else value = {error:[],result:{pair:bars,last:1}};
      return {ok:true,json:async()=>value};
    }));
  }
  it("does not give 100 points to three old trades with fast HTTP responses", async () => {
    providers([8000,8000,8000]);
    const e = await serverEvidence(getAsset("BTC"),now);
    expect(e.score).toBe(0);
    expect(e.live.feedsLive).toBe(0);
    expect(e.failed).toEqual(["coinbase","kraken","bitstamp"]);
    expect(e.quotes).toHaveLength(3);
    expect(e.live.healthy).toBe(false);
  });
  it("penalizes an old supplementary trade without rejecting the existing usable composite", async () => {
    providers([1000,1000,8000]);
    const e = await serverEvidence(getAsset("BTC"),now);
    expect(e.score).toBe(75);
    expect(e.live.feedsLive).toBe(2);
    expect(e.live.healthy).toBe(true);
  });
  it("fully fresh quotes and lookback have score 100", async () => {
    providers([1000,1000,1000]);
    const e = await serverEvidence(getAsset("BTC"),now);
    expect(e.score).toBe(100);
    expect(e.live.healthy).toBe(true);
  });
  it("penalizes 61 complete but stale bars", async () => {
    providers([1000,1000,1000],120000);
    const e = await serverEvidence(getAsset("BTC"),now);
    expect(e.score).toBe(60);
    expect(e.live.bars).toEqual([]);
    expect(e.live.healthy).toBe(false);
  });
});

it("retains safe, distinct response failure reasons without raw error text", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("coinbase")) throw new DOMException("private detail", "TimeoutError");
    if (url.includes("kraken")) return {ok:false,status:503,headers:new Headers()};
    return {ok:true,json:async()=>[{price:"invalid",date:"1"}]};
  }));
  try {
    const result = await restSpot(getAsset("BTC"));
    expect(result).toEqual({quotes:[],failed:["coinbase","kraken","bitstamp"],responseFailures:{
      coinbase:{code:"TIMEOUT"},kraken:{code:"HTTP_ERROR",status:503},bitstamp:{code:"INVALID_PRICE"},
    }});
  } finally {
    vi.unstubAllGlobals();
  }
});
