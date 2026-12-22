import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,expect,it} from "vitest";
import {ResearchReadiness} from "./ResearchReadiness";
import type {CalibrationRecord} from "@/lib/desk/live-calibration";
afterEach(cleanup);
const start=1_800_000_000_000;
function row(i:number,overrides:Partial<CalibrationRecord>={}):CalibrationRecord{
 const s=start+i*900000,e=s+900000,scheduled=s+720000;
 return {asset:"BTC",ticker:"test-"+i,kind:"prediction",minute:12,missed:false,probability:.7,official_result:"YES",model_version:"baseline-gauss",
 rules_sha256:"a".repeat(64),window_start:new Date(s).toISOString(),window_end:new Date(e).toISOString(),scheduled_at:new Date(scheduled).toISOString(),captured_at:new Date(scheduled+500).toISOString(),settled_at:new Date(e+500).toISOString(),yes_ask:.6,no_ask:.41,...overrides};
}
it("counts only matched eligible finished windows and explicitly distinguishes actual validation",()=>{
 render(<ResearchReadiness rows={[...Array.from({length:7},(_,i)=>row(i)),row(8,{no_ask:null}),row(9,{missed:true}),row(10,{asset:"ETH"})]} asset="BTC" status="success" validated={false}/>);
 expect(screen.getByRole("progressbar")).toHaveAttribute("value","7");
 expect(screen.getByText("7 / 30")).toBeVisible();
 expect(screen.getByText(/600 eligible training samples, 60 windows and 5 test folds/)).toBeVisible();
 expect(screen.getByText(/No currently verified validated model/)).toBeVisible();
});
it("never calls reaching thirty successful model validation or creates a signal",()=>{
 render(<ResearchReadiness rows={Array.from({length:37},(_,i)=>row(i))} asset="BTC" status="success" validated={false}/>);
 expect(screen.getByRole("progressbar")).toHaveAttribute("value","30");
 expect(screen.getByText("37 / 30")).toBeVisible();
 expect(screen.getByText(/not proof of reliability/)).toBeVisible();
});
it("does not replace unknown/error history with zero or pretend progress",()=>{
 const {rerender}=render(<ResearchReadiness rows={[]} asset="BTC" status="pending" validated={false}/>);
 expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
 rerender(<ResearchReadiness rows={[row(1)]} asset="BTC" status="error" validated={false}/>);
 expect(screen.getByText(/Progress is unknown/)).toBeVisible();
 expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});
