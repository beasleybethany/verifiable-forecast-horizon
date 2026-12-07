import { describe,expect,it } from "vitest";
import { liveCalibration,type CalibrationRecord } from "./live-calibration";
const start=Date.UTC(2026,11,7,12), iso=(n:number)=>new Date(n).toISOString();
const row:CalibrationRecord={asset:"BTC",ticker:"A",kind:"prediction",minute:12,missed:false,probability:0.8,official_result:"YES",model_version:"v1",rules_sha256:"a".repeat(64),window_start:iso(start),window_end:iso(start+900000),scheduled_at:iso(start+720000),captured_at:iso(start+720100),settled_at:iso(start+900100)};
describe("observed calibration",()=>{
  it("scores official outcomes even for no-entry predictions and groups bins",()=>{
    const x=liveCalibration([row,{...row,ticker:"B",official_result:"NO"}],"BTC");
    expect(x.n).toBe(2);expect(x.brier).toBeCloseTo(0.34);expect(x.accuracy).toBe(0.5);
    expect(x.bins[0]).toMatchObject({n:2,predicted:0.8,actual:0.5});
  });
  it("excludes missed, late, unfinalized, conflicting duplicate or other-model observations",()=>{
    const x=liveCalibration([row,{...row,ticker:"dup"},{...row,ticker:"dup",official_result:"NO"},{...row,ticker:"pending",official_result:"PENDING"},{...row,ticker:"late",captured_at:iso(start+900000)},{...row,ticker:"miss",missed:true},{...row,ticker:"invalid",rules_sha256:null},{...row,ticker:"alt",model_version:"v0"}],"BTC");
    expect(x.n).toBe(1);
  });
});
