import { afterEach, describe, expect, it, vi } from "vitest";
import { krakenBarsResult, spotFeedList, latestKrakenTrade } from "./spot.server";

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
