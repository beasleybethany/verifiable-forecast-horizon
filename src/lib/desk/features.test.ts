import { describe, expect, it } from "vitest";
import { buildFeatures, type Bar } from "./features";

const start=Date.UTC(2026,10,27,12);
const bars:Bar[]=Array.from({length:61},(_,i)=>{
  const c=100+Math.sin(i/4)*0.1;
  return {t:start+i*60_000,o:c,h:c,l:c,c,v:100+i};
});
const valid={bars,price:100,strike:100,remMin:4};
describe("directional research feature integrity",()=>{
  it("produces finite features for valid closed-bar fixtures",()=>{
    const result=buildFeatures(valid);
    expect(result.ok).toBe(true);
    if(result.ok){
      expect(result.f.x.every(Number.isFinite)).toBe(true);
      expect(result.f.baseP).toBeCloseTo(0.5,6);
    }
  });
  it.each([NaN,Infinity,-Infinity,0,-1])("rejects invalid price, strike and time %s",n=>{
    for(const patch of [{price:n},{strike:n},{remMin:n}])
      expect(buildFeatures({...valid,...patch}).ok).toBe(false);
  });
  it("rejects non-minute and invalid timestamps before scoring",()=>{
    for(const t of [NaN,Infinity,start+1]){
      const changed=bars.map((b,i)=>i===0?{...b,t}:b);
      expect(buildFeatures({...valid,bars:changed}).ok).toBe(false);
    }
  });
  it("rejects derived overflow rather than clipping it into a plausible feature",()=>{
    expect(buildFeatures({...valid,price:Number.MAX_VALUE,strike:Number.MIN_VALUE}).ok).toBe(false);
    expect(buildFeatures({...valid,bars:bars.map(b=>({...b,v:Number.MAX_VALUE}))}).ok).toBe(false);
  });
});
