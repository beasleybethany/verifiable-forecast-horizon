// Offline/shadow-only exact target lineage. No provider call, DB write, model
// training, registration, promotion or executable forecast entrypoint.
import { captureTarget, corroborateOfficialSettlement, hasCapturedTarget, recordedTarget, resolveOfficialTarget, sameTarget, type CapturedTargetEvidence } from "./official-target";
import { verifiedTrainingSamples } from "./training-read-integrity";
import type { Bar } from "./features";

export type ResearchLineage = "legacy" | "exact-v1";
export type LegacyWindow = {
  ticker:string;asset:string;series:string;open_time:string;close_time:string;
  strike:number|null;expiration_value:number|null;result:string|null;yes_direction:string|null;rules_sha256:string|null;
};
export type CaptureProof = {
  ticker:string;asset:string;kind:string;minute:number;window_start:string;window_end:string;
  reference:number|null;rules_sha256:string|null;inputs:unknown;
  scheduled_at?:string;captured_at?:string;settled_at?:string|null;missed?:boolean;
  probability?:number|null;official_result?:string;model_version?:string;
};
export type AuditProof = { ticker:string;result:string;rules_sha256:string|null;response:unknown;received_at:string };
export type ExactWindow = LegacyWindow & {
  targetLineage:"exact-v1";target:CapturedTargetEvidence;settlementExact:string;
};
export type PartitionedResearchWindows = {
  legacy:LegacyWindow[];exact:ExactWindow[];excluded:{ticker:string;reason:string}[];
  // Only immutable captures associated with a verified, exclusively matching cohort.
  captures: Record<ResearchLineage,CaptureProof[]>;
};
const WINDOW=900_000;
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const hashOk=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/i.test(x);
const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const epochs=(start:string,end:string)=>({open:Date.parse(start),close:Date.parse(end)});
function group<T extends {ticker:string}>(rows:readonly T[]) {
  const groups=new Map<string,T[]>();
  for (const row of rows) groups.set(row.ticker,[...(groups.get(row.ticker)??[]),row]);
  return groups;
}
async function fingerprint(r:Record<string,unknown>):Promise<string>{
  const bytes=new TextEncoder().encode(JSON.stringify([r["rules_primary"],r["rules_secondary"],r["yes_sub_title"],r["no_sub_title"]]));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
function captureIdentity(p:CaptureProof,w:LegacyWindow):boolean {
  return p.ticker===w.ticker&&p.asset===w.asset&&p.rules_sha256===w.rules_sha256&&
    Date.parse(p.window_start)===Date.parse(w.open_time)&&Date.parse(p.window_end)===Date.parse(w.close_time)&&
    ((p.kind==="prediction"&&[3,6,9,12].includes(p.minute))||(p.kind==="paper"&&p.minute===11));
}
function legacyIdentity(w:LegacyWindow,now:number):boolean {
  const {open,close}=epochs(w.open_time,w.close_time);
  return Number.isSafeInteger(open)&&Number.isSafeInteger(close)&&close-open===WINDOW&&close%WINDOW===0&&close<=now&&
    w.ticker.startsWith(w.series+"-")&&hashOk(w.rules_sha256)&&positive(w.strike)&&positive(w.expiration_value)&&
    ["yes","no"].includes(w.result??"")&&["UP","DOWN"].includes(w.yes_direction??"");
}

async function exactFact(w:LegacyWindow,target:CapturedTargetEvidence,audits:readonly AuditProof[],now:number):Promise<ExactWindow|null> {
  // Multiple stored receipts are fine only when all independently corroborate
  // identical contract facts. Never pick the convenient/latest conflicting receipt.
  if(!audits.length)return null;
  let expirationExact:string|null=null;
  for(const a of audits){
    const r=a.response;
    const receipt=Date.parse(a.received_at);
    if(!object(r)||a.ticker!==w.ticker||a.rules_sha256!==w.rules_sha256||!Number.isFinite(receipt)||
      receipt<Date.parse(w.close_time)||receipt>now||
      r["ticker"]!==w.ticker||r["market_type"]!=="binary"||r["status"]!=="finalized"||
      typeof r["open_time"]!=="string"||typeof r["close_time"]!=="string"||
      Date.parse(r["open_time"])!==Date.parse(w.open_time)||Date.parse(r["close_time"])!==Date.parse(w.close_time)||
      !["yes","no"].includes(String(r["result"]))||a.result!==String(r["result"]).toUpperCase()||
      w.result!==r["result"]||w.yes_direction!=="UP"||await fingerprint(r)!==w.rules_sha256||
      typeof r["expiration_value"]!=="string"||Number(r["expiration_value"])!==w.expiration_value||
      typeof r["floor_strike"]!=="number"||r["floor_strike"]!==w.strike) return null;
    const resolved=resolveOfficialTarget(r,w.series);
    const verified=captureTarget(resolved);
    if(!verified||!sameTarget(verified,target)||!corroborateOfficialSettlement(resolved,r["expiration_value"],r["result"],r["settlement_value_dollars"]))return null;
    if(expirationExact!==null&&expirationExact!==r["expiration_value"])return null;
    expirationExact=r["expiration_value"];
  }
  if(expirationExact===null)return null;
  return {...w,strike:Number(target.exact),expiration_value:Number(expirationExact),targetLineage:"exact-v1",target,settlementExact:expirationExact};
}

/**
 * Complete window cohorts are required: caller may list a ticker in
 * completeCaptureTickers only after a bounded count+pagination check (including
 * genuine zero rows). This helper cannot prove export completeness by itself.
 * cutoverAt is a reviewed prospective UTC window START; null means exact
 * cohort is not enabled. No historical timestamp is inferred from new records.
 */
export async function partitionResearchWindows(args:{
  windows:readonly LegacyWindow[];captures:readonly CaptureProof[];audits:readonly AuditProof[];
  completeCaptureTickers:ReadonlySet<string>;completeAuditTickers:ReadonlySet<string>;cutoverAt:number|null;now:number;
}):Promise<PartitionedResearchWindows>{
  const out:PartitionedResearchWindows={legacy:[],exact:[],excluded:[],captures:{legacy:[],"exact-v1":[]}};
  const all=group(args.windows),captures=group(args.captures),audits=group(args.audits);
  const excluded=(ticker:string,reason:string)=>{out.excluded.push({ticker,reason});};
  const validCutover=args.cutoverAt!==null&&Number.isSafeInteger(args.cutoverAt)&&args.cutoverAt%WINDOW===0&&args.cutoverAt<=args.now;
  const closes=new Map<string,number>();
  for(const w of args.windows){const k=w.asset+":"+Date.parse(w.close_time);closes.set(k,(closes.get(k)??0)+1);}
  for(const [ticker,ws] of all){
    const w=ws[0]!;
    if(!Number.isSafeInteger(args.now)||(args.cutoverAt!==null&&!validCutover)){excluded(ticker,"INVALID_CUTOVER");continue;}
    if(ws.length!==1||closes.get(w.asset+":"+Date.parse(w.close_time))!==1||!legacyIdentity(w,args.now)){excluded(ticker,"AMBIGUOUS_WINDOW");continue;}
    if(!args.completeCaptureTickers.has(ticker)){excluded(ticker,"INCOMPLETE_CAPTURE_EXPORT");continue;}
    const ps=captures.get(ticker)??[];
    const keys=new Set(ps.map(p=>p.kind+":"+p.minute));
    if(keys.size!==ps.length||ps.some(p=>!captureIdentity(p,w))){excluded(ticker,"INVALID_CAPTURE_IDENTITY");continue;}
    const markerCount=ps.filter(p=>hasCapturedTarget(p.inputs)).length;
    const open=Date.parse(w.open_time);
    if(markerCount===0){
      if(validCutover&&open>=args.cutoverAt!){excluded(ticker,"LEGACY_AFTER_CUTOVER");continue;}
      // Retain old numeric facts as legacy only; do not fabricate upgraded target evidence.
      if(ps.some(p=>p.reference!==w.strike)||(w.result==="yes")!==(w.yes_direction==="UP"?w.expiration_value!>=w.strike!:w.expiration_value!<w.strike!)){
        excluded(ticker,"LEGACY_REFERENCE_CONFLICT");continue;
      }
      out.legacy.push({...w});out.captures.legacy.push(...ps);continue;
    }
    if(markerCount!==ps.length){excluded(ticker,"MIXED_CAPTURE_LINEAGE");continue;}
    if(!validCutover||open<args.cutoverAt!){excluded(ticker,"EXACT_BEFORE_APPROVED_CUTOVER");continue;}
    const targets=ps.map(p=>recordedTarget(p.inputs,w.series,p.reference));
    const target=targets[0];
    if(!target||targets.some(r=>!r||!sameTarget(r,target))){excluded(ticker,"INVALID_EXACT_CAPTURE");continue;}
    if(!args.completeAuditTickers.has(ticker)){excluded(ticker,"INCOMPLETE_AUDIT_EXPORT");continue;}
    const fact=await exactFact(w,target,audits.get(ticker)??[],args.now);
    if(!fact){excluded(ticker,"EXACT_OFFICIAL_EVIDENCE_UNAVAILABLE");continue;}
    out.exact.push(fact);out.captures["exact-v1"].push(...ps);
  }
  return out;
}

/** An explicit cohort is mandatory. Never concatenate legacy and exact facts.
 * Only builds shadow samples using the existing feature arithmetic. No
 * walkForward fit, model insert, approval or promotion is performed here. */
export function researchSamples(partition:PartitionedResearchWindows,asset:string,bars:Bar[],now:number,lineage:ResearchLineage){
  const windows=lineage==="legacy"?partition.legacy:partition.exact;
  const built=verifiedTrainingSamples(asset,windows.filter(w=>w.asset===asset),bars,now);
  return {...built,lineage,windows:windows.filter(w=>w.asset===asset).length};
}

/** Score only one asset, checkpoint, target lineage and recorded model version.
 * No fallback to a later quote/settlement and no live promotion decision. */
export function researchEvaluationRows(partition:PartitionedResearchWindows,select:{
  asset:string;minute:3|6|9|12;lineage:ResearchLineage;modelVersion:string;now:number;
}){
  const windows=select.lineage==="legacy"?partition.legacy:partition.exact;
  const byTicker=new Map(windows.map(w=>[w.ticker,w]));
  return partition.captures[select.lineage].flatMap(p=>{
    const w=byTicker.get(p.ticker);
    const due=Date.parse(p.scheduled_at??""),captured=Date.parse(p.captured_at??""),settled=Date.parse(p.settled_at??"");
    if(!w||p.asset!==select.asset||p.kind!=="prediction"||p.minute!==select.minute||
       p.model_version!==select.modelVersion||p.missed!==false||
       typeof p.probability!=="number"||!Number.isFinite(p.probability)||p.probability<0||p.probability>1||
       due!==Date.parse(w.open_time)+p.minute*60_000||captured<due||captured>due+5000||
       !Number.isFinite(captured)||captured>=Date.parse(w.close_time)||
       !Number.isFinite(settled)||settled<Date.parse(w.close_time)||settled>select.now||
       p.official_result!==String(w.result).toUpperCase())return [];
    return [{ticker:p.ticker,windowEnd:w.close_time,p:p.probability,y:p.official_result==="YES"?1:0}];
  });
}

/** Proposed research-only boundary. Neither matching lineage nor green
 * software tests constitutes approval of a candidate for live use. */
export function proposedTargetScoringBoundary(capture:ResearchLineage|"mixed"|"unknown",model:ResearchLineage|"unknown"){
  if(capture==="mixed"||capture==="unknown"||model==="unknown"||capture!==model)
    return {researchAllowed:false,liveAllowed:false,reason:"TARGET_LINEAGE_MISMATCH"} as const;
  if(capture==="exact-v1")return {researchAllowed:true,liveAllowed:false,reason:"EXACT_TARGET_RESEARCH_ONLY"} as const;
  return {researchAllowed:true,liveAllowed:false,reason:"LEGACY_RESEARCH_ONLY"} as const;
}

/** Derive complete ticker membership from counts and uniquely keyed export rows
 * from one consistent read-only DB snapshot. A missing/duplicate/extra row
 * invalidates the affected ticker; caller supplies actual DB count, never a
 * guessed number from the visible page. Explicit zero-count windows are valid. */
export function completeResearchExportTickers<T extends {ticker:string}>(
  expected:ReadonlyMap<string,number>,rows:readonly T[],key:(row:T)=>string,
):ReadonlySet<string>{
  const byTicker=group(rows);
  const complete=new Set<string>();
  for(const [ticker,count] of expected){
    if(!Number.isSafeInteger(count)||count<0)continue;
    const found=byTicker.get(ticker)??[];
    if(found.length!==count)continue;
    const ids=found.map(key);
    if(ids.some(id=>!id)||new Set(ids).size!==ids.length)continue;
    complete.add(ticker);
  }
  return complete;
}
