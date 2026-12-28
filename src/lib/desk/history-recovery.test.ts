import { describe, expect, it } from "vitest";
import { largestMissingClosedRange, closedMinuteEnd, hasFreshClosedCandle, missingClosedRange, recoveryRange, selectHistoryAsset, MINUTE_MS as M, MAX_RANGE_MS, createEmptyHistoryRetry, EMPTY_HISTORY_RETRY_MS } from "./history-recovery";
import { cooldownDeadline, nextFailureStreak, persistedCooldown, rateLimitHeaders } from "./history-cooldown";

describe("escalating historical cooldown", () => {
  const t = Date.UTC(2026,10,28,7);
  it("escalates 5/10/20/40 minutes and caps subsequent local delays", () => {
    expect([1,2,3,4,5].map(n => cooldownDeadline(null,t,n)-t)).toEqual([5,10,20,40,40].map(n=>n*M));
    expect(cooldownDeadline(null,t,4,1)-t).toBe(40*M+30_000);
    expect(cooldownDeadline("3600",t,4,1)-t).toBe(60*M);
  });
  it("expires without renewing and preserves streak until a successful resolution", () => {
    const until = t+5*M;
    const row={status:"open",last_seen:new Date(t).toISOString(),evidence:{until,failureStreak:2}};
    expect(persistedCooldown(row)>until-1).toBe(true);
    expect(persistedCooldown(row)>until).toBe(false);
    expect(nextFailureStreak(row)).toBe(3);
    expect(nextFailureStreak({...row,status:"auto_repaired"})).toBe(1);
    expect(persistedCooldown({...row,status:"resolved"})).toBe(0);
  });
  it("stores only allowlisted 429 response headers", () => {
    const headers = new Headers({"retry-after":"300","x-ratelimit-remaining":"0","set-cookie":"secret","authorization":"secret"});
    expect(rateLimitHeaders(headers)).toEqual({"retry-after":"300","x-ratelimit-remaining":"0"});
  });
});
describe("missing closed range recovery", () => {
  it("repairs an interior gap without refetching stored candles", () => {
    expect(missingClosedRange([0,M,4*M,5*M],0,6*M)).toEqual({start:2*M,end:4*M});
    expect(missingClosedRange([0,M],0,2*M)).toBeNull();
  });
  it("bounds long gaps and excludes the unfinished minute", () => {
    expect(missingClosedRange([],0,400*M)).toEqual({start:0,end:MAX_RANGE_MS});
    expect(closedMinuteEnd(10*M+15_000)).toBe(10*M);
  });
  it("requires a fresh closed candle for training", () => {
    expect(hasFreshClosedCandle(8*M,10*M)).toBe(true);
    expect(hasFreshClosedCandle(8*M,10*M+1)).toBe(false);
    expect(hasFreshClosedCandle(10*M,10*M+1)).toBe(false);
    expect(hasFreshClosedCandle(undefined,10*M)).toBe(false);
  });
  it("prioritizes a missing history timestamp and rotates among missing assets", () => {
    const empty = [{id:"BTC",newest:NaN},{id:"ETH",newest:NaN}];
    const first = selectHistoryAsset(empty, 10*M)?.id;
    const second = selectHistoryAsset(empty, 11*M)?.id;
    expect([first, second].sort()).toEqual(["BTC","ETH"]);
    const mixed = [{id:"BTC",newest:0},{id:"ETH",newest:NaN},{id:"SOL",newest:9*M}];
    expect(selectHistoryAsset(mixed, 10*M)?.id).toBe("ETH");
    expect(selectHistoryAsset([{id:"BTC",newest:NaN}],10*M)?.id).toBe("BTC");
    expect(selectHistoryAsset([],10*M)).toBeUndefined();
  });
  it("selects the most-stale asset and rotates only among equal lag leaders", () => {
    const assets=[{id:"BTC",newest:9*M},{id:"ETH",newest:0},{id:"SOL",newest:0}];
    // ETH and SOL share oldest newest; BTC is fresh-enough relative to them.
    const a = selectHistoryAsset(assets,10*M)?.id;
    const b = selectHistoryAsset(assets,11*M)?.id;
    expect(["ETH","SOL"]).toContain(a);
    expect(["ETH","SOL"]).toContain(b);
    expect(a).not.toBe(b);
    // Single most-stale always wins over fresher stale peers.
    const lagged=[{id:"BTC",newest:8*M},{id:"ETH",newest:0},{id:"SOL",newest:3*M}];
    expect(selectHistoryAsset(lagged,10*M)?.id).toBe("ETH");
    expect(selectHistoryAsset(lagged,11*M)?.id).toBe("ETH");
  });
});

describe("freshness-first closed candle recovery", () => {
  it("recovers the newest missing suffix ahead of an old interior gap for stale assets", () => {
    expect(recoveryRange([0,M,4*M,5*M],0,10*M,true)).toEqual({start:6*M,end:10*M});
  });
  it("retains interior backfill priority for fresh assets", () => {
    expect(recoveryRange([0,M,4*M,5*M],0,6*M,false)).toEqual({start:2*M,end:4*M});
    expect(recoveryRange([0,M,4*M,5*M],0,10*M,false)).toEqual({start:2*M,end:4*M});
  });
  it("caps a long missing suffix to the newest 300 closed minutes", () => {
    expect(recoveryRange([0,M],0,500*M,true)).toEqual({start:200*M,end:500*M});
    expect(recoveryRange([],0,500*M,true)).toEqual({start:200*M,end:500*M});
  });
  it("never refetches a present minute and falls back to an interior gap when there is no missing suffix", () => {
    expect(recoveryRange([0,2*M,3*M],0,4*M,true)).toEqual({start:M,end:2*M});
    expect(recoveryRange([0,M],0,2*M,true)).toBeNull();
    expect(recoveryRange([],0,0,true)).toBeNull();
  });
  it("rejects malformed range boundaries", () => {
    expect(() => recoveryRange([],0,M+1,true)).toThrow();
    expect(() => recoveryRange([],2*M,M,true)).toThrow();
  });
});

describe("missing asset history", () => {
  it("prioritizes missing bounds and rotates missing assets rather than returning undefined", () => {
    const assets = [{ id: "BTC", newest: NaN }, { id: "ETH", newest: NaN }, { id: "SOL", newest: 9*M }];
    expect([selectHistoryAsset(assets, 10*M)?.id, selectHistoryAsset(assets, 11*M)?.id]).toEqual(["BTC", "ETH"]);
  });
});

describe("large history gaps cannot be starved by one unfillable candle",()=>{
  it("selects the large outage instead of repeatedly requesting an earlier no-trade minute",()=>{
    expect(largestMissingClosedRange([0,2*M,3*M,404*M],0,405*M,405*M)).toEqual({start:104*M,end:404*M});
  });
  it("rotates equal gaps without requesting known or unfinished candles",()=>{
    const a=largestMissingClosedRange([0,2*M,4*M],0,5*M,0);
    const b=largestMissingClosedRange([0,2*M,4*M],0,5*M,M);
    expect(a).toEqual({start:M,end:2*M});
    expect(b).toEqual({start:3*M,end:4*M});
    expect(largestMissingClosedRange([0,M],0,2*M,0)).toBeNull();
  });
  it("bounds empty history to the existing 300-minute request cap",()=>{
    expect(largestMissingClosedRange([],0,400*M,400*M)).toEqual({start:100*M,end:400*M});
    expect(()=>largestMissingClosedRange([],0,1,0)).toThrow();
  });
});

describe("bounded optional empty history rechecks",()=>{
  it("defers only short gaps after an empty response, without starving current or large outage recovery",()=>{
    const r=createEmptyHistoryRetry(), gap={start:0,end:5*M}, now=100*M;
    expect(r.deferUntil("DOGE",gap,true,now)).toBeNull();
    r.record("DOGE",gap,true,0,now);
    expect(r.deferUntil("DOGE",{start:7*M,end:8*M},true,now+M)).toBe(now+EMPTY_HISTORY_RETRY_MS);
    expect(r.deferUntil("BTC",gap,true,now+M)).toBeNull();
    expect(r.deferUntil("DOGE",gap,false,now+M)).toBeNull();
    expect(r.deferUntil("DOGE",{start:0,end:6*M},true,now+M)).toBeNull();
    expect(r.deferUntil("DOGE",gap,true,now+EMPTY_HISTORY_RETRY_MS)).toBeNull();
  });
  it("does not throttle from real nonempty data or a stale-data recovery",()=>{
    const r=createEmptyHistoryRetry(),gap={start:0,end:M},now=100*M;
    r.record("DOGE",gap,true,1,now);
    r.record("DOGE",gap,false,0,now);
    expect(r.deferUntil("DOGE",gap,true,now+M)).toBeNull();
  });
});
