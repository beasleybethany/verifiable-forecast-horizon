import { describe, expect, it } from "vitest";
import { recordGapCoverage, type GapRecord } from "./record-gap-coverage";
const base = Date.parse("2026-12-25T09:00:00Z"), step = 900_000;
function row(asset: string, slot:number, missed=false):GapRecord {
  return {asset,kind:"prediction",minute:3,window_start:new Date(base+(slot-1)*step).toISOString(),window_end:new Date(base+slot*step).toISOString(),missed};
}
describe("record-backed calendar gaps",()=>{
  it("counts internal absent windows without asserting an exchange or scheduler cause",()=>{
    const rows=[row("BTC",0),row("BTC",4,true),row("BTC",4,true),row("BTC",5),row("ETH",0),row("ETH",5)];
    const result=recordGapCoverage(rows,base+5*step,"BTC");
    expect(result.summaries[0]).toMatchObject({calendarSlots:6,recorded:3,missedOnly:1,absent:3});
    expect(result.commonKnown).toBe(false);
  });
  it("does not infer coverage for paper-only, unknown asset, malformed or open rows",()=>{
    const rows=[{...row("BTC",0),kind:"paper"},{...row("ETH",1),window_start:"bad"},row("BTC",10),row("GOLD",1)];
    expect(recordGapCoverage(rows,base+step).summaries.every(s=>s.calendarSlots===null)).toBe(true);
  });
  it("only computes global gap across all assets in a shared observed interval",()=>{
    const rows=["BTC","ETH","DOGE","SOL","XRP"].flatMap(a=>[row(a,0),row(a,5)]);
    rows.push(row("BTC",4,true),row("BTC",4,false));
    const result=recordGapCoverage(rows,base+step*5);
    expect(result.commonKnown).toBe(true);
    expect(result.globalGap).toEqual({first:base+step,last:base+3*step,slots:3});
    expect(result.summaries[0]?.missedOnly).toBe(0);
    expect(recordGapCoverage(rows.filter(r=>r.asset!=="DOGE"),base+step*5).commonKnown).toBe(false);
  });
});
