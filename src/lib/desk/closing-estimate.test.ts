import { describe, expect, it } from "vitest";
import { currentClosingEstimate } from "./closing-estimate";
import type { MinuteSignal } from "./minute-signals";
import type { MarketView } from "./types";
const start=Date.UTC(2026,10,27,12);
const end=start+900_000;
const at=start+180_000;
const market={asset:"BTC",ticker:"KXBTC15M-CURRENT",windowStart:start,windowEnd:end,reference:100,mappingVerified:true} as const satisfies Pick<MarketView,"asset"|"ticker"|"windowStart"|"windowEnd"|"reference"|"mappingVerified">;
const snapshot: MinuteSignal={asset:"BTC",ticker:market.ticker,scheduledAt:at,observedAt:at+500,windowEnd:end,pUp:0.75,signal:"NO SIGNAL",quality:"HIGH",researchOnly:false,reason:"Model not validated"};
describe("current contract closing estimate",()=>{
  it("labels valid research directions and ties without inventing an entry",()=>{
    expect(currentClosingEstimate(snapshot,market,at+1000)).toMatchObject({direction:"UP",probability:0.75,current:true});
    expect(currentClosingEstimate({...snapshot,pUp:0.25},market,at+1000)).toMatchObject({direction:"DOWN",probability:0.75});
    expect(currentClosingEstimate({...snapshot,pUp:0.5},market,at+1000)).toMatchObject({direction:"NO BIAS",probability:0.5});
  });
  it("rejects stale or mismatched snapshots at rollover",()=>{
    for(const [s,m,n] of [
      [snapshot,market,at+90_000],
      [snapshot,market,end],
      [snapshot,{...market,ticker:"NEXT"},at+1000],
      [{...snapshot,windowEnd:end+900_000},market,at+1000],
      [{...snapshot,observedAt:at+2000},market,at+1000],
      [{...snapshot,asset:"ETH" as const},market,at+1000],
      [snapshot,undefined,at+1000],
    ] as const) expect(currentClosingEstimate(s,m,n)).toMatchObject({direction:"UNAVAILABLE",probability:null,current:false});
  });
  it("fails closed when source evidence or market reference is missing",()=>{
    for(const pUp of [null,NaN,Infinity,-0.1,1.1]) expect(currentClosingEstimate({...snapshot,pUp},market,at+1000).current).toBe(false);
    expect(currentClosingEstimate({...snapshot,quality:"LOW"},market,at+1000).current).toBe(false);
    expect(currentClosingEstimate(snapshot,{...market,reference:null},at+1000).current).toBe(false);
    expect(currentClosingEstimate(snapshot,{...market,mappingVerified:false},at+1000).current).toBe(false);
  });
});
