import { describe, expect, it } from "vitest";
import { paperQuote, paperCost } from "./paper-demo";
import type { MarketView } from "./types";
const now = 1000000;
const market = { ticker: "KXBTC15M-TEST", mappingVerified: true, status: "open", windowStart: now-1000, windowEnd: now+1000, fetchedAt: now-100, yesAsk: .55, yesBid: .51, noAsk: .49, noBid: .45 } as MarketView;
describe("local paper demo", () => {
  it("uses ask for opening and bid for closing", () => {
    expect(paperQuote(market,"YES","open",now,true)).toBe(55);
    expect(paperQuote(market,"NO","close",now,true)).toBe(45);
  });
  it("rejects stale, future, expired, unverified and missing quotes", () => {
    for (const m of [{...market,fetchedAt:now-600000},{...market,fetchedAt:now+1},{...market,windowEnd:now},{...market,mappingVerified:false},{...market,yesAsk:null},{...market,yesAsk:NaN},{...market,windowStart:NaN}]) expect(paperQuote(m,"YES","open",now,true)).toBeNull();
    expect(paperQuote(market,"YES","open",now,false)).toBeNull();
  });
  it("rejects invalid size or insufficient virtual cash", () => {
    expect(paperCost(55,2,110)).toBe(110);
    expect(paperCost(55,2,109)).toBeNull();
    expect(paperCost(55,11,10000)).toBeNull();
    expect(paperCost(55,1.5,10000)).toBeNull();
  });
});
