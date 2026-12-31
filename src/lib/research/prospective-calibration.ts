// RESEARCH_ONLY: preregistered January 2027 evaluation. No runtime imports or data access.
import { binaryDiagnostics, type ResearchRow } from "./calibration-diagnostics";
export const JANUARY_PROTOCOL = Object.freeze({
  start: Date.UTC(2027,0,1), end: Date.UTC(2027,1,1),
  minWindows: 200, minDays: 30, draws: 5000, seed: 20270101,
  confidence: 59/60, lowerTail: 1/120, upperTail: 119/120,
});
const DAY=86_400_000, MIN=60_000;
const MARKS=[3,6,9,12] as const;
const BUCKETS=["low","middle","high"] as const;
type Bucket=typeof BUCKETS[number];
type Mark=typeof MARKS[number];
type Variant="A"|"B"|"C";
const VARIANTS=["A","B","C"] as const;
type FrozenAsset={ruleTemplateSha256:string; volatilityCutpoints:readonly [number,number]; volatilityMultiplier:number};
export type JanuaryManifest={
  holdoutStart:number; holdoutEnd:number; registeredAt:number; evidenceAsOf:number;
  trainingLabelsAvailableThrough:number; embargoMs:number;
  modelVersion:string; modelSha256:string; inputSha256:string;
  assets:Readonly<Record<string,FrozenAsset>>;
};
export type JanuaryRow=Omit<ResearchRow,"modelPUp"> & {
  // Per-ticker evidence hash may vary with contract subtitle/strike; freeze template separately.
  ruleSha256:string; ruleEvidenceTicker:string; ruleTemplateSha256:string; ruleMappingVerified:boolean;
  settlementRule:"simple-60s"|"unknown-or-other";
  sigmaPerMinute:number; variancePUp:number; calibratedPUp:number;
};
type Eligible={day:number;windowStart:number;ticker:string;ruleSha256:string;ruleTemplateSha256:string;p:Record<Variant,number>;y:0|1;marketPUp:number|null};
const finite=(...n:number[])=>n.every(Number.isFinite);
const probability=(p:unknown):p is number=>typeof p==="number"&&Number.isFinite(p)&&p>=0&&p<=1;
const hash=(s:unknown)=>typeof s==="string"&&/^[0-9a-f]{64}$/i.test(s);
function validateManifest(m:JanuaryManifest){
  if(!finite(m.registeredAt,m.evidenceAsOf,m.trainingLabelsAvailableThrough,m.embargoMs)||
    m.holdoutStart!==JANUARY_PROTOCOL.start||m.holdoutEnd!==JANUARY_PROTOCOL.end||
    m.registeredAt>=m.holdoutStart||m.trainingLabelsAvailableThrough>m.registeredAt||
    m.embargoMs<61*MIN||m.trainingLabelsAvailableThrough+m.embargoMs>m.holdoutStart||
    m.evidenceAsOf<m.holdoutEnd||!m.modelVersion||!hash(m.modelSha256)||!hash(m.inputSha256)||
    !Object.keys(m.assets).length)throw Error("Invalid January preregistration manifest");
  for(const [asset,c] of Object.entries(m.assets)){
    const [a,b]=c.volatilityCutpoints;
    if(!asset||!hash(c.ruleTemplateSha256)||!finite(a,b,c.volatilityMultiplier)||a<=0||a>=b||c.volatilityMultiplier<=0)
      throw Error("Invalid frozen asset configuration");
  }
}
export function effectiveRemainingVariance(remMin:number, rule:JanuaryRow["settlementRule"]){
  return rule==="simple-60s"&&Number.isFinite(remMin)&&remMin>=1?remMin-2/3:null;
}
function rng(seed:number){
  let state=seed>>>0;
  return ()=>{state=(state+0x6d2b79f5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
}
const contrasts=["B-A","C-A","C-B"] as const;
function diff(r:Eligible):[number,number,number]{
  const a=(r.p.A-r.y)**2,b=(r.p.B-r.y)**2,c=(r.p.C-r.y)**2;
  return [b-a,c-a,c-b];
}
function intervals(rows:readonly Eligible[]){
  const sorted=[...rows].sort((a,b)=>a.windowStart-b.windowStart);
  const days=new Map<number,{n:number;s:[number,number,number]}>();
  for(const r of sorted){
    const g=days.get(r.day)??{n:0,s:[0,0,0]},d=diff(r);
    g.n++;for(let i=0;i<3;i++)g.s[i]!+=d[i]!;
    days.set(r.day,g);
  }
  const blocks=[...days.entries()].sort(([a],[b])=>a-b).map(([,g])=>g);
  const n=rows.length;
  const status=n<JANUARY_PROTOCOL.minWindows?"INSUFFICIENT_WINDOWS":
    blocks.length<JANUARY_PROTOCOL.minDays?"INSUFFICIENT_UTC_DAYS":"RESEARCH_ONLY";
  const draws=[[],[],[]] as number[][];
  if(status==="RESEARCH_ONLY"){
    const random=rng(JANUARY_PROTOCOL.seed);
    // Same day-block draws across all 3 paired contrasts; resample whole dates, not rows.
    for(let i=0;i<JANUARY_PROTOCOL.draws;i++){
      let total=0;const sums=[0,0,0];
      for(let j=0;j<blocks.length;j++){
        const g=blocks[Math.floor(random()*blocks.length)]!;
        total+=g.n;for(let k=0;k<3;k++)sums[k]!+=g.s[k]!;
      }
      for(let k=0;k<3;k++)draws[k]!.push(sums[k]!/total);
    }
  }
  return {status,n,blocks:blocks.length,confidence:JANUARY_PROTOCOL.confidence,
    validDraws:status==="RESEARCH_ONLY"?JANUARY_PROTOCOL.draws:0,
    intervals:contrasts.map((name,i)=>{
      const samples=draws[i]!.sort((a,b)=>a-b);
      const q=(p:number)=>samples[Math.floor(p*(samples.length-1))]??null;
      return {name,difference:n?blocks.reduce((sum,b)=>sum+b.s[i]!,0)/n:null,
        lower:q(JANUARY_PROTOCOL.lowerTail),upper:q(JANUARY_PROTOCOL.upperTail)};
    })};
}
function reliability(rows:readonly Eligible[], variant:Variant){
  if(!rows.length)return null;
  const d=binaryDiagnostics(rows.map(r=>({p:r.p[variant],y:r.y})));
  return {...d,bins:d.bins.map(b=>({...b,claimStatus:b.n>=JANUARY_PROTOCOL.minWindows?"DESCRIPTIVE_ONLY":"INSUFFICIENT_WINDOWS",
    signedResidual:b.n>=JANUARY_PROTOCOL.minWindows?b.observedFrequency!-b.meanProbability!:null}))};
}
export function evaluateJanuaryHoldout(rows:readonly JanuaryRow[],manifest:JanuaryManifest){
  validateManifest(manifest);
  const excluded:Record<string,number>={};
  const groups=new Map<string,Eligible[]>(),seen=new Set<string>(),seenTickers=new Set<string>();
  const groupKey=(asset:string,mark:Mark,bucket:Bucket)=>JSON.stringify([asset,mark,bucket]);
  for(const r of rows){
    // Window identity deliberately omits ticker: duplicate tickers cannot inflate sample counts.
    const identity=JSON.stringify([r.asset,r.checkpoint,r.modelVersion,r.windowStart]);
    if(seen.has(identity))throw Error("Duplicate asset/checkpoint/model/window identity");
    seen.add(identity);
    const tickerIdentity=JSON.stringify([r.asset,r.checkpoint,r.modelVersion,r.ticker]);
    if(seenTickers.has(tickerIdentity))throw Error("Duplicate asset/checkpoint/model/ticker identity");
    seenTickers.add(tickerIdentity);
    const asset=Object.hasOwn(manifest.assets,r.asset)?manifest.assets[r.asset]:undefined;
    let reason="";
    if(!asset||!MARKS.includes(r.checkpoint)||!r.ticker||r.modelVersion!==manifest.modelVersion)
      reason="invalid_frozen_identity";
    else if(!finite(r.windowStart,r.windowEnd,r.capturedAt,r.settledAt,r.modelAsOf)||
      r.windowStart% (15*MIN)!==0||r.windowEnd-r.windowStart!==15*MIN||
      r.windowStart<manifest.holdoutStart||r.windowEnd>manifest.holdoutEnd||
      r.modelAsOf>manifest.registeredAt||r.capturedAt<r.windowStart+r.checkpoint*MIN||
      r.capturedAt>r.windowStart+r.checkpoint*MIN+5000||r.capturedAt>=r.windowEnd||
      r.settledAt<r.windowEnd||r.settledAt>manifest.evidenceAsOf)reason="chronology_or_unavailable_label";
    else if(r.settlementRule!=="simple-60s"||!hash(r.ruleSha256)||r.ruleEvidenceTicker!==r.ticker||
      r.ruleMappingVerified!==true||r.ruleTemplateSha256!==asset.ruleTemplateSha256)reason="unsupported_or_unverified_rule";
    else if(r.missed||!r.feedFresh||r.quoteAgeMs===null||!finite(r.quoteAgeMs)||r.quoteAgeMs<0||r.quoteAgeMs>4000)
      reason="missed_or_stale";
    else if(!probability(r.baselinePUp)||!probability(r.variancePUp)||!probability(r.calibratedPUp)||
      (r.marketPYes!==null&&!probability(r.marketPYes))||!finite(r.sigmaPerMinute)||r.sigmaPerMinute<=0||
      !["YES","NO"].includes(r.officialResult)||!["UP","DOWN"].includes(r.yesDirection))
      reason="invalid_probability_or_official_result";
    if(reason){excluded[reason]=(excluded[reason]??0)+1;continue;}
    const [a,b]=asset!.volatilityCutpoints;
    const bucket=r.sigmaPerMinute<a?"low":r.sigmaPerMinute<b?"middle":"high";
    const key=groupKey(r.asset,r.checkpoint,bucket);
    const rows=groups.get(key)??[];
    const y=Number((r.officialResult==="YES")===(r.yesDirection==="UP")) as 0|1;
    rows.push({day:Math.floor(r.windowStart/DAY),windowStart:r.windowStart,ticker:r.ticker,ruleSha256:r.ruleSha256,ruleTemplateSha256:r.ruleTemplateSha256,p:{A:r.baselinePUp,B:r.variancePUp,C:r.calibratedPUp},y,
      marketPUp:r.marketPYes===null?null:r.yesDirection==="UP"?r.marketPYes:1-r.marketPYes});
    groups.set(key,rows);
  }
  const diagnostics=Object.keys(manifest.assets).sort().flatMap(asset=>MARKS.flatMap(checkpoint=>BUCKETS.map(bucket=>{
    const eligible=groups.get(groupKey(asset,checkpoint,bucket))??[];
    const marketRows=eligible.filter(r=>r.marketPUp!==null);
    return {asset,checkpoint,bucket,n:eligible.length,marketMatchedCount:marketRows.length,
      ruleEvidence:eligible.map(({ticker,windowStart,ruleSha256,ruleTemplateSha256})=>({ticker,windowStart,ruleSha256,ruleTemplateSha256})).sort((a,b)=>a.windowStart-b.windowStart),
      primary:intervals(eligible),variants:VARIANTS.map(variant=>({variant,diagnostics:reliability(eligible,variant)})),
      market:marketRows.length?binaryDiagnostics(marketRows.map(r=>({p:r.marketPUp!,y:r.y}))):null,
      marketMatchedVariants:VARIANTS.map(variant=>({variant,diagnostics:reliability(marketRows,variant)}))};
  })));
  return {status:"RESEARCH_ONLY" as const,excluded,diagnostics};
}

