import { render,screen,cleanup } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { afterEach,expect,it,vi } from "vitest";
import { DataTimes } from "./DataStatus";
vi.mock("@/lib/desk-data.functions",()=>({getPublicHistoricalCoverage:vi.fn(async()=>({checkedAt:"2026-12-27T18:32:00Z",assets:[{asset:"BTC",latest:"2026-12-25T08:45:00Z",status:"stale"}]}))}));
afterEach(cleanup);
it("shows compact same-day quote and full Central date for earlier candles",async()=>{
 const now=Date.parse("2026-12-27T18:32:00Z");
 render(<QueryClientProvider client={new QueryClient()}><DataTimes asset="BTC" now={now} quote="Fresh" quoteAt={now-1000}/></QueryClientProvider>);
 const recent=screen.getByText("12:31:59 PM CST");
 expect(recent.closest("time")).toHaveAttribute("title","Dec 27, 12:31:59 PM CST");
 expect(recent).toHaveAttribute("aria-hidden","true");
 const exact=screen.getByText("Dec 27, 12:31:59 PM CST");
 expect(exact).toHaveClass("sr-only");
 expect(exact.closest("time")).not.toHaveAttribute("aria-label");
 const old=await screen.findByText("Dec 25, 2:45:00 AM CST");
 expect(old).toHaveAttribute("datetime","2026-12-25T08:45:00.000Z");
 expect(old).toBeVisible();
});
