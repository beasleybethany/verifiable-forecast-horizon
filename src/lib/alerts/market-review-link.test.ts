import { describe,it,expect } from "vitest";
import { kalshiReviewLink } from "./market-review-link";
describe("read-only Kalshi market review URLs",()=>{
  it.each(["BTC","ETH","SOL","XRP","DOGE"])("links the exact %s event and market without selecting an order",asset=>{
    const ticker=`KX${asset}15M-26DEC280900-00`;
    const url=new URL(kalshiReviewLink(asset,ticker)!);
    expect(url.origin).toBe("https://kalshi.com");
    expect(url.pathname).toBe(`/markets/kx${asset.toLowerCase()}15m/${asset.toLowerCase()}-15-min/kx${asset.toLowerCase()}15m-26dec280900`);
    expect([...url.searchParams.entries()]).toEqual([["marketTicker",ticker]]);
  });
  it("never constructs links for unrelated, malformed or injected tickers",()=>{
    expect(kalshiReviewLink("ETH","KXBTC15M-26DEC280900-00")).toBeNull();
    expect(kalshiReviewLink("BTC","KXBTC15M-TEST")).toBeNull();
    expect(kalshiReviewLink("BTC","KXBTC15M-26DEC280900-00?redirect=evil")).toBeNull();
  });
});
