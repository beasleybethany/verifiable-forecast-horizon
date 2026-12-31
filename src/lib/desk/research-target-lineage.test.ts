import { describe, expect, it } from "vitest";
import { captureTarget, resolveOfficialTarget } from "./official-target";
import { partitionResearchWindows, researchSamples, researchEvaluationRows, proposedTargetScoringBoundary, completeResearchExportTickers, type AuditProof, type CaptureProof, type LegacyWindow } from "./research-target-lineage";
const dt=(n:number)=>new Date(n).toISOString();
const close=Date.parse("2026-12-31T17:45:00Z"),open=close-900000,now=close+300_000;
const raw={
 ticker:"KXDOGE15M-26DEC311245-45",market_type:"binary",status:"finalized",strike_type:"greater_or_equal",
 floor_strike:0.046034,custom_strike:{strike_type:"greater_or_equal",floor_strike:"0.0460346",round_digits:"7"},
 yes_sub_title:"Target Price: $0.0460346",no_sub_title:"Target price: TBD",
 rules_primary:"If the simple average of the sixty seconds of CF Benchmarks' DOGEUSDRTI before 12:45 PM EST on Dec 31, 2026 is at least the simple average of the sixty seconds of CF Benchmarks' DOGEUSDRTI before 12:30 PM EST on December 31, 2026, then the market resolves to Yes.",
 open_time:dt(open),close_time:dt(close),expiration_value:"0.0459759",result:"no",settlement_value_dollars:"0.0000",
};
async function fixture(){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([raw.rules_primary,null,raw.yes_sub_title,raw.no_sub_title])));
 const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
 const target=captureTarget(resolveOfficialTarget(raw,"KXDOGE15M"))!;
 const window:LegacyWindow={ticker:raw.ticker,asset:"DOGE",series:"KXDOGE15M",open_time:dt(open),close_time:dt(close),
  strike:raw.floor_strike,expiration_value:Number(raw.expiration_value),result:raw.result,yes_direction:"UP",rules_sha256:hash};
 const capture:CaptureProof={ticker:raw.ticker,asset:"DOGE",kind:"prediction",minute:3,window_start:dt(open),window_end:dt(close),
  reference:Number(target.exact),rules_sha256:hash,inputs:{targetReference:target}};
 const audit:AuditProof={ticker:raw.ticker,result:"NO",rules_sha256:hash,response:raw,received_at:dt(close+1000)};
 const set=new Set([raw.ticker]);
 return {window,capture,audit,params:{windows:[window],captures:[capture],audits:[audit],completeCaptureTickers:set,completeAuditTickers:set,cutoverAt:open,now}};
}
describe("prospective window target lineage",()=>{
 it("derives an exact shadow fact from immutable capture and official audit without rewriting the old window",async()=>{
  const f=await fixture();
  const immutable=Object.freeze(f.window);
  const partition=await partitionResearchWindows({...f.params,windows:[immutable]});
  expect(partition.legacy).toEqual([]);
  expect(partition.exact).toHaveLength(1);
  expect(partition.exact[0]).toMatchObject({strike:0.0460346,targetLineage:"exact-v1",target:{version:1,exact:"0.0460346",decimals:7},settlementExact:"0.0459759"});
  expect(immutable.strike).toBe(0.046034);
  expect(partition.captures["exact-v1"]).toEqual([f.capture]);
  expect(partition.excluded).toEqual([]);
 });
 it("excludes an entire mixed legacy/exact ticker from either cohort",async()=>{
  const f=await fixture();
  const mixed={...f.capture,minute:6,reference:raw.floor_strike,inputs:null};
  const result=await partitionResearchWindows({...f.params,captures:[f.capture,mixed]});
  expect(result.exact).toEqual([]);expect(result.legacy).toEqual([]);
  expect(result.excluded).toEqual([{ticker:raw.ticker,reason:"MIXED_CAPTURE_LINEAGE"}]);
 });
 it("retains legacy before cutover; never treats a post-cutover legacy insert as exact",async()=>{
  const f=await fixture();
  const capture={...f.capture,reference:raw.floor_strike,inputs:null};
  const pre=await partitionResearchWindows({...f.params,cutoverAt:close,captures:[capture]});
  expect(pre.legacy).toEqual([f.window]);expect(pre.exact).toEqual([]);
  const post=await partitionResearchWindows({...f.params,captures:[capture]});
  expect(post.legacy).toEqual([]);expect(post.excluded[0]?.reason).toBe("LEGACY_AFTER_CUTOVER");
 });
 it("requires a reviewed prospective boundary and complete capture/audit exports",async()=>{
  const f=await fixture();
  for(const patch of [{cutoverAt:null},{cutoverAt:close},{cutoverAt:open+1},
   {completeCaptureTickers:new Set<string>()},{completeAuditTickers:new Set<string>()},
   {audits:[]},{captures:[f.capture,f.capture]}]){
    const result=await partitionResearchWindows({...f.params,...patch});
    expect(result.exact).toEqual([]);expect(result.legacy).toEqual([]);expect(result.excluded).toHaveLength(1);
  }
 });
 it("rejects malformed metadata and conflicting duplicate audit facts instead of choosing the convenient receipt",async()=>{
  const f=await fixture();
  const bad={...f.capture,inputs:{targetReference:{version:1,exact:"0.0460346"}}};
  expect((await partitionResearchWindows({...f.params,captures:[bad]})).excluded[0]?.reason).toBe("INVALID_EXACT_CAPTURE");
  const conflicting={...f.audit,response:{...raw,expiration_value:"0.0459758"}};
  expect((await partitionResearchWindows({...f.params,audits:[f.audit,conflicting]})).excluded[0]?.reason).toBe("EXACT_OFFICIAL_EVIDENCE_UNAVAILABLE");
  for(const response of [{...raw,yes_sub_title:"Target Price: $0.0460345"},{...raw,status:"closed"},
   {...raw,settlement_value_dollars:"1.0000"},{...raw,rules_primary:"not the captured rules"}]){
    const result=await partitionResearchWindows({...f.params,audits:[{...f.audit,response}]});
    expect(result.exact).toEqual([]);
  }
 });
 it("accepts a corroborated exact equality YES; the legacy top-level target remains immutable",async()=>{
  const f=await fixture();
  const w={...f.window,expiration_value:0.0460346,result:"yes"};
  const a={...f.audit,result:"YES",response:{...raw,expiration_value:"0.0460346",result:"yes",settlement_value_dollars:"1.0000"}};
  const r=await partitionResearchWindows({...f.params,windows:[w],audits:[a]});
  expect(r.exact[0]).toMatchObject({strike:0.0460346,settlementExact:"0.0460346",result:"yes"});
  expect(w.strike).toBe(0.046034);
 });
 it("only passes explicitly selected, non-pooled windows to existing shadow feature generation",async()=>{
  const f=await fixture();
  const previous={...f.window,ticker:"KXDOGE15M-PREV",open_time:dt(open-900000),close_time:dt(open)};
  const partition=await partitionResearchWindows({...f.params,windows:[previous,f.window],completeCaptureTickers:new Set([previous.ticker,raw.ticker])});
  const bars=Array.from({length:120},(_,i)=>{const c=.046+Math.sin(i)*.0001;return{t:open+(i-100)*60000,c,o:c,h:c+.00001,l:c-.00001,v:1};});
  const legacy=researchSamples(partition,"DOGE",bars,now,"legacy");
  const exact=researchSamples(partition,"DOGE",bars,now,"exact-v1");
  expect(legacy.windows).toBe(1);expect(exact.windows).toBe(1);
  expect(legacy.samples).toHaveLength(4);expect(exact.samples).toHaveLength(4);
  expect(legacy.samples.every(r=>r.key===open)).toBe(true);
  expect(exact.samples.every(r=>r.key===close)).toBe(true);
 });
});

it("keeps scoring explicit per lineage, asset, checkpoint and model; excludes mixed windows and stale captures",async()=>{
 const f=await fixture();
 const observation={...f.capture,scheduled_at:dt(open+180000),captured_at:dt(open+180001),
   settled_at:dt(close+1000),missed:false,probability:.3,official_result:"NO",model_version:"baseline-gauss"};
 const partition=await partitionResearchWindows({...f.params,captures:[observation]});
 const selection={asset:"DOGE",minute:3,lineage:"exact-v1",modelVersion:"baseline-gauss",now} as const;
 expect(researchEvaluationRows(partition,selection)).toEqual([{ticker:raw.ticker,windowEnd:dt(close),p:.3,y:0}]);
 expect(researchEvaluationRows(partition,{...selection,lineage:"legacy"})).toEqual([]);
 expect(researchEvaluationRows(partition,{...selection,modelVersion:"other"})).toEqual([]);
 const mixed=await partitionResearchWindows({...f.params,captures:[observation,{...f.capture,minute:6,reference:raw.floor_strike,inputs:null}]});
 expect(researchEvaluationRows(mixed,selection)).toEqual([]);
 const stale=await partitionResearchWindows({...f.params,captures:[{...observation,captured_at:dt(open+185001)}]});
 expect(researchEvaluationRows(stale,selection)).toEqual([]);
});
it("does not treat exact target lineage, green tests or matching model as a live promotion",()=>{
 expect(proposedTargetScoringBoundary("exact-v1","legacy")).toMatchObject({researchAllowed:false,liveAllowed:false});
 expect(proposedTargetScoringBoundary("exact-v1","exact-v1")).toMatchObject({researchAllowed:true,liveAllowed:false});
 expect(proposedTargetScoringBoundary("mixed","exact-v1")).toMatchObject({researchAllowed:false,liveAllowed:false});
 expect(proposedTargetScoringBoundary("legacy","legacy")).toMatchObject({researchAllowed:true,liveAllowed:false});
});

it("derives complete export tickers only from exact counts and unique rows, including real zero counts",()=>{
 const expected=new Map([["A",2],["B",0],["C",1],["D",1],["E",1],["F",1]]);
 const rows=[{ticker:"A",id:"1"},{ticker:"A",id:"2"},{ticker:"C",id:"3"},
  {ticker:"D",id:"4"},{ticker:"D",id:"5"},{ticker:"E",id:""},{ticker:"OTHER",id:"7"}];
 const result=completeResearchExportTickers(expected,rows,r=>r.id);
 expect([...result]).toEqual(["A","B","C"]);
 expect([...completeResearchExportTickers(new Map([["A",2]]),[{ticker:"A",id:"1"},{ticker:"A",id:"1"}],r=>r.id)]).toEqual([]);
});
