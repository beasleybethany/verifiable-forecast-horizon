import { describe, expect, it } from "vitest";
import { closedCandles, hasFreshLookback } from "./candle-integrity";
const M = 60_000;
const row = (t:number) => ({ t, o:100, h:101, l:99, c:100, v:1 });
describe("verified closed candles", () => {
  it("rejects future, current, invalid, and duplicate timestamps", () => {
    expect(closedCandles([row(0), row(M), row(M), row(2*M+1), {...row(2*M),v:-1}, row(3*M), row(4*M)],3*M+1)).toEqual([row(0)]);
  });
  it("requires fresh consecutive actual candles, not just a count", () => {
    const bars = Array.from({length:61},(_,i)=>row(i*M));
    expect(hasFreshLookback(bars,61*M)).toBe(true);
    expect(hasFreshLookback(bars,63*M)).toBe(false);
    expect(hasFreshLookback([...bars.slice(0,60),row(61*M)],62*M)).toBe(false);
  });
});
