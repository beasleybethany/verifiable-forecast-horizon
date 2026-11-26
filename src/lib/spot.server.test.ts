import { describe, expect, it } from "vitest";
import { spotFeedList } from "./spot.server";

describe("server spot-feed freshness", () => {
  const asset = { coinbase: "BTC-USD", krakenRest: "XBTUSD", bitstamp: "btcusd" };

  it("uses REST response latency as a conservative freshness proxy", () => {
    const feeds = spotFeedList(asset, [
      { source: "coinbase", price: 65000, latencyMs: 250 },
      { source: "kraken", price: 65001, latencyMs: 4100 },
      { source: "bitstamp", price: 64999, latencyMs: 300 },
    ]);
    expect(feeds).toEqual([
      { name: "coinbase", ageSec: 0.25, critical: true },
      { name: "kraken", ageSec: 4.1, critical: true },
      { name: "bitstamp", ageSec: 0.3, critical: false },
    ]);
  });

  it("marks a missing critical provider as infinitely old", () => {
    const feeds = spotFeedList(asset, [
      { source: "coinbase", price: 65000, latencyMs: 250 },
      { source: "bitstamp", price: 64999, latencyMs: 300 },
    ]);
    expect(feeds.find((feed) => feed.name === "kraken")).toEqual({
      name: "kraken",
      ageSec: Number.POSITIVE_INFINITY,
      critical: true,
    });
  });
});
