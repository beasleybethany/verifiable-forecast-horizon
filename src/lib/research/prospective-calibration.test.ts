import {describe,expect,it} from "vitest";
import {effectiveRemainingVariance,evaluateJanuaryHoldout,JANUARY_PROTOCOL,type JanuaryManifest,type JanuaryRow} from "./prospective-calibration";
const start=JANUARY_PROTOCOL.start,day=86400000,hash="a".repeat(64);
const manifest:JanuaryManifest={holdoutStart:start,holdoutEnd:JANUARY_PROTOCOL.end,registeredAt:start-2*day,
 evidenceAsOf:JANUARY_PROTOCOL.end+day,trainingLabelsAvailableThrough:start-3*day,embargoMs:2*day,
 modelVersion:"frozen",modelSha256:hash,inputSha256:hash,assets:{BTC:{ruleTemplateSha256:hash,volatilityCutpoints:[.002,.004],volatilityMultiplier:1}}};
const row=(d:number=0,j:number=0,overrides:Partial<JanuaryRow>={}):JanuaryRow=>{
 const w=start+d*day+j*900000;
 return {asset:"BTC",checkpoint:3,modelVersion:"frozen",ticker:`BTC-${d}-${j}`,windowStart:w,windowEnd:w+900000,
 capturedAt:w+180000,settledAt:w+901000,modelAsOf:start-3*day,missed:false,quoteAgeMs:1000,feedFresh:true,
 officialResult:d%2?"NO":"YES",yesDirection:"UP",baselinePUp:.65,variancePUp:.66,calibratedPUp:.67,marketPYes:.6,
 settlementRule:"simple-60s",ruleSha256:hash,ruleEvidenceTicker:`BTC-${d}-${j}`,ruleTemplateSha256:hash,ruleMappingVerified:true,sigmaPerMinute:.001,...overrides};
};
const rows=(days=30)=>Array.from({length:days},(_,d)=>Array.from({length:7},(_,j)=>row(d,j))).flat();
const low=(r:ReturnType<typeof evaluateJanuaryHoldout>)=>r.diagnostics.find(x=>x.asset==="BTC"&&x.checkpoint===3&&x.bucket==="low")!;
describe("January prospective preregistration",()=>{
 it("uses exact 98.333...% tails and fixed minimums",()=>{
   expect(JANUARY_PROTOCOL).toMatchObject({minWindows:200,minDays:30,draws:5000,seed:20270101});
   expect(JANUARY_PROTOCOL.lowerTail).toBe(1/120);expect(JANUARY_PROTOCOL.upperTail).toBe(119/120);
   expect(JANUARY_PROTOCOL.confidence).toBe(59/60);
   const insufficient=low(evaluateJanuaryHoldout(rows().slice(-199),manifest));
   expect(insufficient.primary.status).toBe("INSUFFICIENT_WINDOWS");
   expect(insufficient.primary.intervals.every(x=>x.lower===null&&x.upper===null)).toBe(true);
   const enough=low(evaluateJanuaryHoldout(rows().slice(-200),manifest));
   expect(enough.n).toBe(200);expect(enough.primary.blocks).toBe(29); // 200 rows need independent days too
   expect(enough.primary.status).toBe("INSUFFICIENT_UTC_DAYS");
   const allDays=rows().filter(r=>r.windowStart!==start+900000).slice(0,199).concat(row(29,6));
   const passing=low(evaluateJanuaryHoldout(allDays,manifest));
   expect(passing.primary).toMatchObject({n:200,blocks:30,status:"RESEARCH_ONLY",validDraws:5000});
   expect(passing.primary.intervals.map(x=>x.name)).toEqual(["B-A","C-A","C-B"]);
 });
 it("is permutation invariant and uses common draws for identical candidates",()=>{
   const rs=rows().map(r=>({...r,calibratedPUp:r.variancePUp}));
   const a=low(evaluateJanuaryHoldout(rs,manifest)).primary;
   expect(a).toEqual(low(evaluateJanuaryHoldout([...rs].reverse(),manifest)).primary);
   expect(a.intervals[0]).toMatchObject({lower:a.intervals[1]!.lower,upper:a.intervals[1]!.upper});
   expect(a.intervals[2]).toMatchObject({difference:0,lower:0,upper:0});
 });
 it("rejects duplicate window independently of ticker and mismatched/future evidence",()=>{
   expect(()=>evaluateJanuaryHoldout([row(),row(0,0,{ticker:"OTHER"})],manifest)).toThrow(/Duplicate/);
   expect(()=>evaluateJanuaryHoldout([], {...manifest,holdoutEnd:manifest.holdoutEnd+day})).toThrow(/manifest/);
   expect(()=>evaluateJanuaryHoldout([], {...manifest,registeredAt:start})).toThrow(/manifest/);
   expect(()=>evaluateJanuaryHoldout([], {...manifest,evidenceAsOf:manifest.holdoutEnd-1})).toThrow(/manifest/);
   const bad=[row(0,0,{settlementRule:"unknown-or-other"}),row(0,1,{quoteAgeMs:4001}),
     row(0,2,{modelAsOf:start}),row(0,3,{ruleTemplateSha256:"b".repeat(64)})];
   const r=evaluateJanuaryHoldout(bad,manifest);
   expect(r.excluded).toEqual({unsupported_or_unverified_rule:2,missed_or_stale:1,chronology_or_unavailable_label:1});
   expect(r.diagnostics.every(x=>x.n===0)).toBe(true);
 });
 it("retains distinct per-ticker evidence hashes under one frozen verified template",()=>{
   const b="b".repeat(64);
   const valid=low(evaluateJanuaryHoldout([row(),row(0,1,{ruleSha256:b})],manifest));
   expect(valid.n).toBe(2);
   expect(valid.ruleEvidence.map(r=>r.ruleSha256)).toEqual([hash,b]);
   expect(valid.ruleEvidence.every(r=>r.ruleTemplateSha256===hash)).toBe(true);
   const invalid=evaluateJanuaryHoldout([row(0,0,{ruleSha256:"bad"}),row(0,1,{ruleEvidenceTicker:"NOT-THIS-TICKER"}),
     row(0,2,{ruleMappingVerified:false}),row(0,3,{ruleTemplateSha256:b})],manifest);
   expect(invalid.excluded).toEqual({unsupported_or_unverified_rule:4});
   expect(()=>evaluateJanuaryHoldout([row(),row(0,1,{ticker:"BTC-0-0",ruleEvidenceTicker:"BTC-0-0"})],manifest)).toThrow(/Duplicate/);
 });
 it("keeps fixed volatility/mark strata and reliability bins separate",()=>{
   const r=evaluateJanuaryHoldout([row(),row(0,1,{sigmaPerMinute:.002,marketPYes:null}),row(0,2,{checkpoint:6,capturedAt:start+2*900000+360000,sigmaPerMinute:.004})],manifest);
   expect(r.diagnostics).toHaveLength(12);
   expect(r.diagnostics.filter(x=>x.n===1).map(x=>[x.checkpoint,x.bucket])).toEqual([[3,"low"],[3,"middle"],[6,"high"]]);
   expect(r.diagnostics.find(x=>x.bucket==="middle")?.marketMatchedCount).toBe(0);
   expect(low(r).variants[0]!.diagnostics!.bins.every(b=>b.claimStatus==="INSUFFICIENT_WINDOWS")).toBe(true);
 });
 it("restricts effective variance to simple 60-second average with sufficient horizon",()=>{
   expect(effectiveRemainingVariance(3,"simple-60s")).toBeCloseTo(7/3);
   expect(effectiveRemainingVariance(12,"simple-60s")).toBeCloseTo(34/3);
   expect(effectiveRemainingVariance(.99,"simple-60s")).toBeNull();
   expect(effectiveRemainingVariance(3,"unknown-or-other")).toBeNull();
 });
});

