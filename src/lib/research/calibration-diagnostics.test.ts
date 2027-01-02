import {describe,expect,it} from "vitest";
import {binaryDiagnostics,pairedDayBootstrap,evaluateFrozenHoldout,type ResearchRow,type FrozenHoldout} from "./calibration-diagnostics";
const start=Date.UTC(2026,11,1), day=86400000;
const cfg:FrozenHoldout={trainingLabelsAvailableThrough:start-day,holdoutStart:start,holdoutEnd:start+7*day,evidenceAsOf:start+8*day,embargoMs:60000,seed:17,draws:200};
const row=(overrides:Partial<ResearchRow>={}):ResearchRow=>({asset:"BTC",checkpoint:3,modelVersion:"frozen",ticker:"BTC-A",windowStart:start,windowEnd:start+900000,capturedAt:start+180000,settledAt:start+901000,modelAsOf:start-day,missed:false,quoteAgeMs:1000,feedFresh:true,officialResult:"YES",yesDirection:"UP",modelPUp:.65,baselinePUp:.5,marketPYes:.7,...overrides});
describe("isolated frozen holdout diagnostics",()=>{
 it("reconciles Murphy decomposition with binned Brier and separately reports raw residual",()=>{
  const d=binaryDiagnostics([{p:.61,y:1},{p:.69,y:0}]);
  expect(d.rawMinusBinned).not.toBeCloseTo(0);
  expect(d.binnedBrier).toBeCloseTo(d.reliability-d.resolution+d.uncertainty);
  expect(d.rawBrier).toBeCloseTo(d.binnedBrier+d.rawMinusBinned);
  expect(d.ece).toBeCloseTo(.15);
 });
 it("never pools assets or checkpoints, normalizes YES mapping, leaves missing implied quote absent",()=>{
  const result=evaluateFrozenHoldout([row(),row({asset:"ETH",ticker:"ETH-A",marketPYes:null}),row({checkpoint:6,capturedAt:start+360000,yesDirection:"DOWN",marketPYes:.8})],cfg);
  expect(result.diagnostics).toHaveLength(3);
  expect(result.diagnostics.find(x=>x.asset==="ETH")?.marketMatchedCount).toBe(0);
  expect(result.diagnostics.find(x=>x.asset==="ETH")?.market).toBeNull();
  expect(result.diagnostics.find(x=>x.checkpoint===6)?.market?.rawBrier).toBeCloseTo(.04);
  expect(result.diagnostics[0]?.pairedBaseline.status).toBe("INSUFFICIENT_INDEPENDENT_DAYS");
 });
 it("rejects duplicate evidence and bad chronology/missed/stale rows",()=>{
  expect(()=>evaluateFrozenHoldout([row(),row()],cfg)).toThrow(/Duplicate/);
  expect(()=>evaluateFrozenHoldout([row()],{...cfg,trainingLabelsAvailableThrough:start})).toThrow(/chronological/);
  const bad=[row({ticker:"A",missed:true}),row({ticker:"B",quoteAgeMs:4001}),row({ticker:"C",settledAt:cfg.evidenceAsOf+1}),row({ticker:"D",modelAsOf:start}),row({ticker:"E",capturedAt:start+186000})];
  expect(evaluateFrozenHoldout(bad,cfg)).toMatchObject({diagnostics:[],excluded:{missed_or_stale:2,chronology_or_unavailable_label:3}});
 });
 it("uses deterministic whole-day paired resampling, reports insufficient blocks instead of apparent precision",()=>{
  const pairs=Array.from({length:7},(_,i)=>({day:i,model:.8,reference:.5,y:(i%2) as 0|1}));
  const a=pairedDayBootstrap(pairs,17,200);
  expect(a).toEqual(pairedDayBootstrap([...pairs].reverse(),17,200));
  expect(a).toMatchObject({n:7,blocks:7,validDraws:200,invalidDraws:0,status:"RESEARCH_ONLY"});
  expect(pairedDayBootstrap(pairs.slice(0,3),17,200)).toMatchObject({lower:null,upper:null,status:"INSUFFICIENT_INDEPENDENT_DAYS"});
 });
});
