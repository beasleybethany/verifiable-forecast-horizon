import { describe, expect, it } from "vitest";
import { settlementHistoryRange, settlementTickerBatch } from "./settlement-queue";
const HOUR=3_600_000, STEP=300_000;
describe("settlement queue fairness without changing scoring",()=>{
  it("reserves 20 current tickers even when hundreds of old ties remain",()=>{
    const recent=Array.from({length:20},(_,i)=>({ticker:"new"+i}));
    const history=Array.from({length:100},(_,i)=>({ticker:"old"+i}));
    expect(settlementTickerBatch(recent,history)).toEqual([...recent,...history.slice(0,20)].map(x=>x.ticker));
  });
  it("uses spare capacity, deduplicates, and never exceeds the unchanged 40 ticker maximum",()=>{
    const history=Array.from({length:50},(_,i)=>({ticker:"old"+i}));
    expect(settlementTickerBatch([{ticker:"new"},{ticker:"new"}],history)).toEqual(["new",...history.slice(0,39).map(x=>x.ticker)]);
    expect(settlementTickerBatch([],[])).toEqual([]);
  });
  it("rotates every older hour while never overlapping the recent lane",()=>{
    const now=Date.UTC(2026,11,28,14,5), oldest=now-6*HOUR;
    const starts=new Set<number>();
    for(let i=0;i<6;i++){
      const at=now+i*STEP,r=settlementHistoryRange(at,oldest)!;
      starts.add(r.start);
      expect(r.end).toBeLessThanOrEqual(at-HOUR);
      expect(r.end-r.start).toBeLessThanOrEqual(HOUR);
    }
    expect(starts.size).toBe(6);
  });
  it("does not request a historical lane for an empty or recent queue",()=>{
    const now=Date.UTC(2026,11,28,14);
    expect(settlementHistoryRange(now,null)).toBeNull();
    expect(settlementHistoryRange(now,now-HOUR)).toBeNull();
  });
});
