import { describe, expect, it } from "vitest";
import { completeTrainingRows, verifiedTrainingSamples } from "./training-read-integrity";
const ok = (value: number[]): PromiseFulfilledResult<number[]> => ({ status: "fulfilled", value });
const bad: PromiseRejectedResult = { status: "rejected", reason: new Error("failed") };
const read = (pages: PromiseSettledResult<number[]>[], n: number) => completeTrainingRows(pages, n, 2, x => x);
describe("complete historical training reads", () => {
  it("preserves complete ordered rows and permits genuinely empty history", () => {
    expect(read([ok([1, 2]), ok([3])], 3)).toEqual([1, 2, 3]);
    expect(read([], 0)).toEqual([]);
  });
  it("rejects a failed, missing, short or excessive page", () => {
    expect(() => read([ok([1, 2]), bad], 3)).toThrow();
    expect(() => read([ok([1, 2])], 3)).toThrow();
    expect(() => read([ok([1]), ok([3])], 3)).toThrow();
    expect(() => read([ok([1, 2]), ok([3, 4])], 3)).toThrow();
  });
  it("rejects duplicate, unordered or invalid timestamps", () => {
    expect(() => read([ok([1, 2]), ok([2])], 3)).toThrow();
    expect(() => read([ok([2, 1])], 2)).toThrow();
    expect(() => read([ok([NaN])], 1)).toThrow();
  });
});

describe("official-settlement training samples",()=>{
  const open=Date.UTC(2026,11,30,12);
  const close=open+900_000;
  const window={ticker:"KXDOGE15M-TEST",asset:"DOGE",series:"KXDOGE15M",open_time:new Date(open).toISOString(),close_time:new Date(close).toISOString(),strike:100,expiration_value:100,result:"yes",yes_direction:"UP",rules_sha256:"a".repeat(64)};
  const bars=Array.from({length:90},(_,i)=>{
    const c=100+Math.sin(i);
    return {t:open+(i-75)*60000,o:c,h:c+1,l:c-1,c,v:1};
  });
  it("scores all four marks using only real closed bars; exact settlement tie is UP",()=>{
    const result=verifiedTrainingSamples("DOGE",[window],bars,close+1000);
    expect(result.samples).toHaveLength(4);
    expect(result.samples.every(r=>r.y===1)).toBe(true);
    expect(result.excluded).toBe(0);
    expect(result.samples.map(r=>r.t)).toEqual([3,6,9,12].map(m=>open+m*60000));
  });
  it("excludes every affected lookback instead of fabricating a short missing candle",()=>{
    const result=verifiedTrainingSamples("DOGE",[window],bars.filter(b=>b.t!==open-60000),close+1000);
    expect(result.samples).toEqual([]);
    expect(result.excluded).toBe(4);
  });
  it("excludes an invalid OHLC observation instead of silently treating it as real training data",()=>{
    const result=verifiedTrainingSamples("DOGE",[window],bars.map(b=>b.t===open-60000?{...b,h:0}:b),close+1000);
    expect(result.excluded).toBe(4);
  });
  it("supports verified reversed YES direction including equality",()=>{
    const result=verifiedTrainingSamples("DOGE",[{...window,yes_direction:"DOWN",result:"no"}],bars,close+1000);
    expect(result.samples).toHaveLength(4);
    expect(result.samples.every(r=>r.y===1)).toBe(true);
  });
  it.each([
    {result:"no"}, {yes_direction:"UNKNOWN"}, {expiration_value:null}, {strike:0}, {rules_sha256:""},
    {series:"KXBTC15M"}, {asset:"BTC"}, {close_time:new Date(close+1000).toISOString()},
  ])("rejects invalid official window evidence: %j",patch=>{
    const result=verifiedTrainingSamples("DOGE",[{...window,...patch}],bars,close+1000);
    expect(result.samples).toEqual([]);
    expect(result.excluded).toBe(4);
  });
  it("rejects ambiguous duplicate closed rounds and future settlements",()=>{
    expect(verifiedTrainingSamples("DOGE",[window,{...window,ticker:"KXDOGE15M-OTHER"}],bars,close+1000).samples).toEqual([]);
    expect(verifiedTrainingSamples("DOGE",[window],bars,close-1).samples).toEqual([]);
  });
});
