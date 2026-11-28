import { describe, expect, it } from "vitest";
import { orderHistoryJobs, shouldQueueBackfill, HISTORY_MINUTE_MS, type HistoryJob } from "./history-order";
const ids = ["BTC", "ETH", "SOL", "XRP", "DOGE"];
const jobs: HistoryJob[] = ids.flatMap(id => [
  {kind:"cb", asset:{id}, historyLane:"recent"},
  {kind:"cb", asset:{id}, historyLane:"backfill"},
  {kind:"kw", asset:{id}},
]);
describe("fair historical provider scheduling", () => {
  it("gives every asset and lane first priority over ten consecutive minutes", () => {
    const first = Array.from({length:10}, (_,i) => orderHistoryJobs(jobs,ids,i*HISTORY_MINUTE_MS).find(j=>j.kind==="cb")!);
    expect(new Set(first.map(j=>`${j.asset.id}:${j.historyLane}`)).size).toBe(10);
  });
  it("preserves every original job and keeps Kalshi positions unchanged", () => {
    const out = orderHistoryJobs(jobs,ids,7*HISTORY_MINUTE_MS);
    expect(out).toHaveLength(jobs.length);
    expect(new Set(out)).toEqual(new Set(jobs));
    jobs.forEach((j,i)=>{ if(j.kind==="kw") expect(out[i]).toBe(j); });
  });
  it("uses the fixed registry even when some assets have no due jobs", () => {
    const subset=jobs.filter(j=>j.asset.id!=="BTC"&&j.asset.id!=="ETH");
    expect(orderHistoryJobs(subset,ids,4*HISTORY_MINUTE_MS).find(j=>j.kind==="cb")?.asset.id).toBe("SOL");
  });
  it("fails closed on unknown lanes or assets and invalid timestamps", () => {
    expect(()=>orderHistoryJobs([{kind:"cb",asset:{id:"BTC"}}],ids,0)).toThrow();
    expect(()=>orderHistoryJobs([{kind:"cb",asset:{id:"X"},historyLane:"recent"}],ids,0)).toThrow();
    expect(()=>orderHistoryJobs(jobs,ids,NaN)).toThrow();
    expect(()=>orderHistoryJobs(jobs,["BTC","BTC"],0)).toThrow();
  });
});

describe("freshness outranks backfill", () => {
  it("holds the backfill lane while recent candles are behind", () => {
    expect(shouldQueueBackfill(true)).toBe(false);
  });

  it("reopens the backfill lane once recent candles are current", () => {
    expect(shouldQueueBackfill(false)).toBe(true);
  });
});
