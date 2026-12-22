import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { KalshiMarketReview } from "./KalshiMarketReview";
import type { MarketView } from "@/lib/desk/types";
afterEach(cleanup);
const now=Date.parse("2026-12-21T19:30:00Z");
const market={series:"KXBTC15M",ticker:"KXBTC15M-26DEC211430-30",reference:40000,mappingVerified:true,yesDirection:"UP",status:"active",yesAsk:.53,noAsk:.48,
  fetchedAt:now-250,windowStart:now-60_000,windowEnd:now+840_000} as MarketView;
it("shows both equal-weight quote choices and opens only Kalshi’s public homepage",()=>{
  const {container}=render(<KalshiMarketReview contract={market} now={now}/>);
  container.querySelector("details")!.open=true;
  expect(screen.getByText(market.ticker)).toBeVisible();
  expect(screen.getByText(/YES \$0.5300 · NO \$0.4800/)).toBeVisible();
  const link=screen.getByRole("link",{name:"Open Kalshi (new tab)"});
  expect(link).toHaveAttribute("href","https://kalshi.com/");
  expect(container.querySelector("form,input,button")).toBeNull();
});
it.each([{fetchedAt:now-5000},{fetchedAt:now+1},{noAsk:null},{yesAsk:.05},{mappingVerified:false},{yesDirection:null},{ticker:"KXETH15M-MISMATCH"},{series:"KXSILVER15M"},{reference:null}])
("does not expose a selected-market handoff with stale or unverified evidence (%j)",override=>{
  const {container}=render(<KalshiMarketReview contract={{...market,...override}} now={now}/>);
  expect(container.querySelector("a")).toBeNull();
  expect(container).toHaveTextContent("Waiting for a fresh two-sided quote");
});
