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
  it("revisits the delayed Dec 28 14:00 UTC window during the observed long-backlog schedule",()=>{
    const oldest=Date.parse("2026-12-21T03:30:00Z");
    const delayed=Date.parse("2026-12-28T14:00:00Z");
    const first=Date.parse("2026-12-29T04:00:01Z");
    const end=Date.parse("2026-12-31T04:00:00Z");
    const visits:number[]=[];
    for(let at=first;at<end;at+=STEP){
      const range=settlementHistoryRange(at,oldest)!;
      expect(range.start).toBeGreaterThanOrEqual(Math.floor(oldest/HOUR)*HOUR);
      expect(range.end).toBeLessThanOrEqual(at-HOUR);
      expect(range.end).toBeGreaterThan(range.start);
      if(range.start===delayed)visits.push(at);
    }
    expect(visits).toHaveLength(2);
  });
  it("covers all already eligible long-backlog hours within an otherwise uninterrupted UTC day",()=>{
    const oldest=Date.parse("2026-12-21T03:30:00Z");
    const day=Date.parse("2026-12-30T00:00:00Z");
    const seen=new Set<number>();
    for(let at=day+1000;at<day+24*HOUR;at+=STEP)seen.add(settlementHistoryRange(at,oldest)!.start);
    for(let hour=Math.floor(oldest/HOUR)*HOUR;hour<day-HOUR;hour+=HOUR)expect(seen.has(hour)).toBe(true);
  });
  it("does not request a historical lane for an empty or recent queue",()=>{
    const now=Date.UTC(2026,11,28,14);
    expect(settlementHistoryRange(now,null)).toBeNull();
    expect(settlementHistoryRange(now,now-HOUR)).toBeNull();
  });
});
