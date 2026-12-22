import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,expect,it} from "vitest";
import {roundTiming,RoundProgress} from "./RoundProgress";
import type {MarketView} from "@/lib/desk/types";
afterEach(cleanup);
const start=1_800_000_000_000,end=start+900000;
const contract={windowStart:start,windowEnd:end} as MarketView;
it("uses exact 3:00–5:30 remaining, inclusive, and actual elapsed fraction",()=>{
 for(const left of [330000,300000,180000])expect(roundTiming(start,end,end-left)?.open).toBe(true);
 expect(roundTiming(start,end,end-330001)?.open).toBe(false);
 expect(roundTiming(start,end,end-179999)?.open).toBe(false);
 expect(roundTiming(start,end,end)?.open??null).toBeNull();
 expect(roundTiming(start,end,start-1)).toBeNull();
 expect(roundTiming(start,end-1,start)).toBeNull();
 const t=roundTiming(start,end,start+570000)!;
 expect(t.zoneStart).toBeCloseTo(63.333333);
 expect(t.zoneWidth).toBeCloseTo(16.666667);
 expect(t.percent).toBeCloseTo(63.333333);
});
it("reports the open time interval without saying a paper entry or real order is ready",()=>{
 render(<RoundProgress contract={contract} now={end-300000}/>);
 expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow","600");
 expect(screen.getByText(/All other safety checks still need to pass/)).toBeVisible();
});
it("does not invent a timer without a verified round",()=>{
 render(<RoundProgress contract={null} now={start}/>);
 expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
 expect(screen.getByText("Waiting for a verified round timer.")).toBeVisible();
});
