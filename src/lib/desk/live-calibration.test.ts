import { describe,expect,it } from "vitest";
import { liveCalibration,matchedBrierSkill,type CalibrationRecord } from "./live-calibration";
const start=Date.UTC(2026,11,7,12), iso=(n:number)=>new Date(n).toISOString();
const row:CalibrationRecord={asset:"BTC",ticker:"A",kind:"prediction",minute:12,missed:false,probability:0.8,official_result:"YES",model_version:"v1",rules_sha256:"a".repeat(64),window_start:iso(start),window_end:iso(start+900000),scheduled_at:iso(start+720000),captured_at:iso(start+720100),settled_at:iso(start+900100)};
describe("observed calibration",()=>{
  it("scores official outcomes even for no-entry predictions and groups bins",()=>{
    const x=liveCalibration([row,{...row,ticker:"B",official_result:"NO"}],"BTC");
    expect(x.n).toBe(2);expect(x.brier).toBeCloseTo(0.34);expect(x.ece).toBeCloseTo(.3);expect(x.accuracy).toBe(0.5);
    expect(x.bins[0]).toMatchObject({n:2,predicted:0.8,actual:0.5});
  });
  it("excludes missed, late, unfinalized, conflicting duplicate or other-model observations",()=>{
    const x=liveCalibration([row,{...row,ticker:"dup"},{...row,ticker:"dup",official_result:"NO"},{...row,ticker:"pending",official_result:"PENDING"},{...row,ticker:"late",captured_at:iso(start+900000)},{...row,ticker:"miss",missed:true},{...row,ticker:"invalid",rules_sha256:null},{...row,ticker:"alt",model_version:"v0"}],"BTC");
    expect(x.n).toBe(1);
  });
});

describe("same-checkpoint market comparison", () => {
  it("scores the forecast and market on identical quote-matched records only", () => {
    const x=liveCalibration([
      {...row,yes_ask:.6,no_ask:.5},
      {...row,ticker:"B",probability:.2,official_result:"NO",yes_ask:.45,no_ask:.60},
      {...row,ticker:"HUGE-ERROR-WITHOUT-QUOTE",probability:1,official_result:"NO"},
      {...row,ticker:"CROSSED",yes_ask:.4,no_ask:.5},
      {...row,ticker:"OTHER-MARK",minute:11,yes_ask:.5,no_ask:.5},
      {...row,ticker:"DUPLICATE",yes_ask:.5,no_ask:.5},
      {...row,ticker:"DUPLICATE",yes_ask:.6,no_ask:.5},
    ],"BTC");
    expect(x.n).toBe(4);
    expect(x.paired).toMatchObject({n:2,missing:2});
    expect(x.paired.forecastBrier).toBeCloseTo(.04);
    expect(x.paired.marketBrier).toBeCloseTo((.45**2+.425**2)/2);
    expect(x.paired.forecastBrier).not.toBeCloseTo(x.brier!);
  });

  it("does not replace missing, one-sided, nonfinite, or out-of-range quotes with 50/50", () => {
    const x=liveCalibration([
      {...row,yes_ask:.5},
      {...row,ticker:"BAD",yes_ask:NaN,no_ask:.5},
      {...row,ticker:"ZERO",yes_ask:1,no_ask:0},
      {...row,ticker:"OTHER-ASSET",asset:"ETH",yes_ask:.5,no_ask:.5},
      {...row,ticker:"LATE",captured_at:iso(start+726000),yes_ask:.5,no_ask:.5},
    ],"BTC");
    expect(x.paired).toEqual({n:0,missing:3,forecastBrier:null,marketBrier:null});
  });
});

it("computes skill only for sufficient paired windows and a nonzero market error",()=>{
  expect(matchedBrierSkill(29,.2,.25)).toBeNull();
  expect(matchedBrierSkill(30,.2,.25)).toBeCloseTo(.2);
  expect(matchedBrierSkill(30,.3,.25)).toBeCloseTo(-.2);
  expect(matchedBrierSkill(30,.2,0)).toBeNull();
  expect(matchedBrierSkill(30,null,.2)).toBeNull();
  expect(matchedBrierSkill(30,.2,NaN)).toBeNull();
});
it("weights calibration bins by number of official results",()=>{
  const x=liveCalibration([row,{...row,ticker:"B",official_result:"NO"},{...row,ticker:"C",probability:.1,official_result:"NO"}],"BTC");
  expect(x.ece).toBeCloseTo((.3*2+.1)/3);
  expect(liveCalibration([],"BTC").ece).toBeNull();
});

  describe("boundary calibration fixtures on distinct settled windows", () => {
    const window = (i: number, probability: number, outcome: "YES" | "NO"): CalibrationRecord => {
      const t = start + i * 900_000;
      return {...row, ticker: `FIXTURE-${i}`, probability, official_result: outcome,
        window_start: iso(t), window_end: iso(t+900_000), scheduled_at: iso(t+720_000),
        captured_at: iso(t+720_100), settled_at: iso(t+900_100), yes_ask:.51, no_ask:.51};
    };
    it("withholds empty samples", () => {
      const s = liveCalibration([], "BTC");
      expect(s).toMatchObject({n:0,brier:null,ece:null,accuracy:null,bins:[],paired:{n:0,forecastBrier:null,marketBrier:null}});
      expect(matchedBrierSkill(s.paired.n,s.paired.forecastBrier,s.paired.marketBrier)).toBeNull();
    });
    it("scores p=0 and p=1 with all YES outcomes using hand-calculated values", () => {
      const s=liveCalibration(Array.from({length:30},(_,i)=>window(i,i<15?0:1,"YES")),"BTC");
      expect(s.n).toBe(30);
      expect(s.brier).toBeCloseTo(.5); // 15 errors of 1 squared, 15 of 0
      expect(s.ece).toBeCloseTo(.5); // bins both contain 15, distances 1 and 0
      expect(s.bins).toEqual([{label:"0–10%",n:15,predicted:0,actual:1},{label:"90–100%",n:15,predicted:1,actual:1}]);
      expect(s.paired.forecastBrier).toBeCloseTo(.5);
      expect(s.paired.marketBrier).toBeCloseTo(.25);
      expect(matchedBrierSkill(s.paired.n,s.paired.forecastBrier,s.paired.marketBrier)).toBeCloseTo(-1);
    });
    it("scores perfect p=0 forecasts when all outcomes are NO", () => {
      const s=liveCalibration(Array.from({length:30},(_,i)=>window(i,0,"NO")),"BTC");
      expect(s.brier).toBe(0); expect(s.ece).toBe(0); expect(s.accuracy).toBe(1);
      expect(matchedBrierSkill(s.paired.n,s.paired.forecastBrier,s.paired.marketBrier)).toBe(1);
    });
  });

it("keeps early and late checkpoint calibration separate and rejects mismatched schedules",()=>{
 const early={...row,minute:3,scheduled_at:iso(start+180000),captured_at:iso(start+180100)};
 const earlyWrong={...early,ticker:"wrong",scheduled_at:iso(start+720000),captured_at:iso(start+720100)};
 const six={...row,minute:6,scheduled_at:iso(start+360000),captured_at:iso(start+360100)};
 const rows=[early,earlyWrong,six,row];
 expect(liveCalibration(rows,"BTC",3).n).toBe(1);
 expect(liveCalibration(rows,"BTC",6).n).toBe(1);
 expect(liveCalibration(rows,"BTC",9).n).toBe(0);
 expect(liveCalibration(rows,"BTC",12).n).toBe(1);
});
