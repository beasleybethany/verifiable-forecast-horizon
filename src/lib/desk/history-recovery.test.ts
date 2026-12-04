import { describe, expect, it } from "vitest";
import { closedMinuteEnd, hasFreshClosedCandle, missingClosedRange, recoveryRange, selectHistoryAsset, prioritizeFreshness, MINUTE_MS as M, MAX_RANGE_MS } from "./history-recovery";
import { cooldownDeadline, nextFailureStreak, persistedCooldown, rateLimitHeaders, canResolveHistoryCooldown } from "./history-cooldown";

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

describe("cooldown integrity across multi-asset batches", () => {
  const ok = (value: number): PromiseSettledResult<number> => ({status:"fulfilled",value});
  const failed: PromiseSettledResult<number> = {status:"rejected",reason:new Error("HTTP 429")};
  it("never clears cooldown after a partially successful batch or deferred request", () => {
    expect(canResolveHistoryCooldown([ok(3), failed])).toBe(false);
    expect(canResolveHistoryCooldown([failed, ok(3)])).toBe(false);
    expect(canResolveHistoryCooldown([ok(3), {status:"rejected",reason:new Error("deferred")}])).toBe(false);
    expect(canResolveHistoryCooldown([ok(0), ok(0)])).toBe(false);
    expect(canResolveHistoryCooldown([])).toBe(false);
    expect(canResolveHistoryCooldown([ok(0), ok(3)])).toBe(true);
  });
  it("selects missing history timestamps without skipping cooldown lookup", () => {
    const missing = [{id:"BTC",newest:NaN},{id:"ETH",newest:NaN}];
    expect([selectHistoryAsset(missing,10*M)?.id,selectHistoryAsset(missing,11*M)?.id].sort()).toEqual(["BTC","ETH"]);
    expect(selectHistoryAsset([{id:"BTC",newest:NaN},{id:"ETH",newest:0}],10*M)?.id).toBe("BTC");
  });
});

describe("provider fairness for recent candle requests", () => {
  it("prioritizes missing and oldest stored candles ahead of fresh assets", () => {
    const assets = [{id:"BTC",newest:99*M},{id:"ETH",newest:98*M},{id:"XRP",newest:0},{id:"DOGE",newest:2*M},{id:"SOL",newest:NaN}];
    expect(prioritizeFreshness(assets,100*M).map(a=>a.id)).toEqual(["SOL","XRP","DOGE","ETH","BTC"]);
    expect(assets[0]?.id).toBe("BTC");
  });
  it("rotates equal timestamps deterministically and preserves all assets", () => {
    const assets = ["BTC","ETH","SOL"].map(id=>({id,newest:0}));
    expect(prioritizeFreshness(assets,0).map(a=>a.id)).toEqual(["BTC","ETH","SOL"]);
    expect(prioritizeFreshness(assets,M).map(a=>a.id)).toEqual(["ETH","SOL","BTC"]);
    expect(prioritizeFreshness(assets,2*M).map(a=>a.id)).toEqual(["SOL","BTC","ETH"]);
    expect(prioritizeFreshness([],0)).toEqual([]);
  });
});