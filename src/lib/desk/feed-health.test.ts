import { describe, expect, it } from "vitest";
import { classifyFeedHealth, isFreshCriticalFeed, isFreshExchangeEvent, hasAgreedPrices, recordedSpotFaults, recordedFeedFaultLabel } from "./feed-health";

describe("feed health display classification", () => {
  it("labels a complete healthy feed set healthy", () => {
    expect(classifyFeedHealth({ healthy: true, feedsLive: 3, feedsTotal: 3 })).toEqual({ status: "healthy", label: "Healthy" });
  });

  it("labels partial live feeds degraded even when the minimum composite is usable", () => {
    expect(classifyFeedHealth({ healthy: true, feedsLive: 2, feedsTotal: 3 })).toEqual({ status: "degraded", label: "Degraded" });
  });

  it("labels feeds degraded when live sources do not meet the model's health gate", () => {
    expect(classifyFeedHealth({ healthy: false, feedsLive: 1, feedsTotal: 3 })).toEqual({ status: "degraded", label: "Degraded" });
  });

  it("labels absent or fully stale feeds unavailable", () => {
    expect(classifyFeedHealth(undefined)).toEqual({ status: "unavailable", label: "Unavailable" });
    expect(classifyFeedHealth({ healthy: false, feedsLive: 0, feedsTotal: 3 })).toEqual({ status: "unavailable", label: "Unavailable" });
  });

  it("labels malformed, negative, fractional, or impossible feed counts unavailable", () => {
    const invalid = [
      { healthy: true, feedsLive: Number.NaN, feedsTotal: 3 },
      { healthy: true, feedsLive: 2, feedsTotal: Number.POSITIVE_INFINITY },
      { healthy: true, feedsLive: -1, feedsTotal: 3 },
      { healthy: true, feedsLive: 1.5, feedsTotal: 3 },
      { healthy: true, feedsLive: 4, feedsTotal: 3 },
      { healthy: true, feedsLive: 1, feedsTotal: 0 },
    ];
    for (const input of invalid) {
      expect(classifyFeedHealth(input)).toEqual({ status: "unavailable", label: "Unavailable" });
    }
  });
});

describe("critical websocket event freshness", () => {
  it("accepts recent exchange events received within the four-second latency budget", () => {
    expect(isFreshCriticalFeed({ ageMs: 500, latencyMs: 4000 })).toBe(true);
  });

  it("rejects old exchange events even when the socket message was just received", () => {
    expect(isFreshCriticalFeed({ ageMs: 10, latencyMs: 4001 })).toBe(false);
  });

  it("rejects future, invalid, or missing event timestamps", () => {
    expect(isFreshCriticalFeed({ ageMs: 10, latencyMs: -1 })).toBe(false);
    expect(isFreshCriticalFeed({ ageMs: 10, latencyMs: Number.NaN })).toBe(false);
    expect(isFreshCriticalFeed({ ageMs: 10, latencyMs: null })).toBe(false);
  });

  it("uses the canonical four-second default receipt-age boundary", () => {
    expect(isFreshCriticalFeed({ ageMs: 3999, latencyMs: 10 })).toBe(true);
    expect(isFreshCriticalFeed({ ageMs: 4000, latencyMs: 10 })).toBe(true);
    expect(isFreshCriticalFeed({ ageMs: 4001, latencyMs: 10 })).toBe(false);
  });

  it("enforces an explicit four-second critical receipt-age boundary", () => {
    expect(isFreshCriticalFeed({ ageMs: 3999, latencyMs: 10 }, 4000, 4000)).toBe(true);
    expect(isFreshCriticalFeed({ ageMs: 4000, latencyMs: 10 }, 4000, 4000)).toBe(true);
    expect(isFreshCriticalFeed({ ageMs: 4001, latencyMs: 10 }, 4000, 4000)).toBe(false);
  });

  it("rejects stale receipts and invalid receipt ages", () => {
    expect(isFreshCriticalFeed({ ageMs: 20_001, latencyMs: 10 })).toBe(false);
    expect(isFreshCriticalFeed({ ageMs: -1, latencyMs: 10 })).toBe(false);
  });
});

describe("exchange event age and consensus", () => {
  it("rejects an event whose transport plus receipt age exceeds four seconds", () => {
    expect(isFreshExchangeEvent({ ageMs: 1000, latencyMs: 3000 })).toBe(true);
    expect(isFreshExchangeEvent({ ageMs: 1001, latencyMs: 3000 })).toBe(false);
    expect(isFreshExchangeEvent({ ageMs: 0, latencyMs: -1 })).toBe(false);
  });
  it("fails closed on missing, invalid or divergent prices", () => {
    expect(hasAgreedPrices(0.149)).toBe(true);
    for (const spread of [null, NaN, Infinity, -0.1, 0.15, 1]) expect(hasAgreedPrices(spread)).toBe(false);
  });
});

it("diagnoses an old trade that arrived promptly and distinguishes supplementary data",()=>{
  const faults=recordedSpotFaults([{source:"coinbase",price:1,eventAt:96_000,receivedAt:100_000,latencyMs:50},
    {source:"kraken",price:1,eventAt:95_999,receivedAt:100_000,latencyMs:50}],100_000);
  expect(faults).toEqual([{venue:"kraken",required:true,code:"FEED_STALE",ageMs:4001,ageAtReceiptMs:4001},{venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE"}]);
  expect(recordedFeedFaultLabel(faults[0]!)).toContain("limit 4s");
});
it("does not infer historical causes without source evidence",()=>{
  expect(recordedSpotFaults(null,100_000)).toEqual([]);
  expect(recordedSpotFaults([{token:"private"}],100_000)).toEqual([]);
  expect(recordedSpotFaults([{source:"kraken",price:1,eventAt:100_001,receivedAt:100_000,latencyMs:10}],100_000)).toContainEqual({venue:"kraken",required:true,code:"FEED_TIMESTAMP_INVALID"});
});

it("distinguishes stale venue trades on arrival from evidence aged while capturing",()=>{
  const faults=recordedSpotFaults([
    {source:"coinbase",price:1,eventAt:94_000,receivedAt:99_000,latencyMs:100},
    {source:"kraken",price:1,eventAt:95_900,receivedAt:96_000,latencyMs:100},
  ],100_000);
  expect(recordedFeedFaultLabel(faults[0]!)).toContain("already old when received");
  expect(recordedFeedFaultLabel(faults[1]!)).toContain("became too old before capture");
  expect(recordedFeedFaultLabel({venue:"kraken",required:true,code:"FEED_STALE",ageMs:5000})).not.toContain("when received");
});
