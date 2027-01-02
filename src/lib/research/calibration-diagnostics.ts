// RESEARCH_ONLY. Offline diagnostics from frozen, official settled holdout rows.
// No runtime imports, model selection, persistence, network calls or trading.
export type ResearchRow = {
  asset: string; checkpoint: 3|6|9|12; modelVersion: string; ticker: string;
  windowStart: number; windowEnd: number; capturedAt: number; settledAt: number;
  modelAsOf: number; missed: boolean; quoteAgeMs: number|null; feedFresh: boolean;
  officialResult: "YES"|"NO"; yesDirection: "UP"|"DOWN";
  modelPUp: number; baselinePUp: number; marketPYes: number|null;
};
export type FrozenHoldout = {
  trainingLabelsAvailableThrough: number; holdoutStart: number; holdoutEnd: number;
  evidenceAsOf: number; embargoMs: number; seed: number; draws: number;
};
type Observation = {p:number; y:0|1};
const DAY=86_400_000, MIN=60_000;
const prob=(p:unknown):p is number=>typeof p==="number"&&Number.isFinite(p)&&p>=0&&p<=1;
const finite=(...n:number[])=>n.every(Number.isFinite);
export function binaryDiagnostics(observations: readonly Observation[]) {
  if(!observations.length || observations.some(r=>!prob(r.p)||(r.y!==0&&r.y!==1))) throw Error("No valid binary observations");
  const n=observations.length, mean=observations.reduce((s,r)=>s+r.y,0)/n;
  const rawBrier=observations.reduce((s,r)=>s+(r.p-r.y)**2,0)/n;
  // Explicit numeric log-loss cap for exactly zero/one probabilities; report it with the metric.
  const epsilon=1e-15;
  const logLoss=observations.reduce((s,r)=>{const p=Math.min(1-epsilon,Math.max(epsilon,r.p));return s-(r.y?Math.log(p):Math.log1p(-p));},0)/n;
  const groups=Array.from({length:10},()=>[] as Observation[]);
  for(const r of observations)groups[Math.min(9,Math.floor(r.p*10))]!.push(r);
  let reliability=0,resolution=0,ece=0,binnedBrier=0;
  const bins=groups.map((g,i)=>{
    if(!g.length)return {lower:i/10,upper:(i+1)/10,n:0,meanProbability:null,observedFrequency:null};
    const p=g.reduce((s,r)=>s+r.p,0)/g.length, y=g.reduce((s,r)=>s+r.y,0)/g.length,w=g.length/n;
    reliability+=w*(p-y)**2; resolution+=w*(y-mean)**2; ece+=w*Math.abs(p-y);
    binnedBrier+=g.reduce((s,r)=>s+(p-r.y)**2,0)/n;
    return {lower:i/10,upper:(i+1)/10,n:g.length,meanProbability:p,observedFrequency:y};
  });
  const uncertainty=mean*(1-mean);
  // Murphy decomposition is exact for the binned forecast, not the raw forecast.
  return {n,rawBrier,logLoss,logLossEpsilon:epsilon,ece,bins,reliability,resolution,uncertainty,binnedBrier,rawMinusBinned:rawBrier-binnedBrier};
}
type Paired = {day:number; model:number; reference:number; y:0|1};
function random(seed:number) {
  let state=seed>>>0;
  return ()=>{state=(state+0x6d2b79f5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
}
export function pairedDayBootstrap(rows:readonly Paired[],seed:number,draws:number) {
  if(!Number.isSafeInteger(seed)||!Number.isInteger(draws)||draws<100||draws>5000)throw Error("Invalid bootstrap settings");
  if(rows.some(r=>!finite(r.day)||!prob(r.model)||!prob(r.reference)||(r.y!==0&&r.y!==1)))throw Error("Invalid paired rows");
  const days=new Map<number,Paired[]>();
  for(const r of rows){const group=days.get(r.day)??[];group.push(r);days.set(r.day,group);}
  const blocks=[...days.entries()].sort((a,b)=>a[0]-b[0]).map(([,rs])=>rs.slice().sort((a,b)=>a.model-b.model||a.reference-b.reference||a.y-b.y));
  const effect=(rs:readonly Paired[])=>rs.reduce((s,r)=>s+(r.model-r.y)**2-(r.reference-r.y)**2,0)/rs.length;
  const difference=rows.length?effect(blocks.flat()):null;
  if(blocks.length<5)return {n:rows.length,blocks:blocks.length,difference,lower:null,upper:null,validDraws:0,invalidDraws:0,status:"INSUFFICIENT_INDEPENDENT_DAYS" as const};
  const rng=random(seed), effects:number[]=[];
  for(let i=0;i<draws;i++){
    const sample:Paired[]=[];
    // Both forecasts use exactly the same resampled whole UTC-day blocks.
    for(let j=0;j<blocks.length;j++) sample.push(...blocks[Math.floor(rng()*blocks.length)]!);
    const d=effect(sample);if(Number.isFinite(d)) effects.push(d);
  }
  effects.sort((a,b)=>a-b);
  const q=(p:number)=>effects[Math.floor(p*(effects.length-1))]??null;
  return {n:rows.length,blocks:blocks.length,difference,lower:q(.025),upper:q(.975),validDraws:effects.length,invalidDraws:draws-effects.length,status:"RESEARCH_ONLY" as const};
}
export function evaluateFrozenHoldout(rows:readonly ResearchRow[],cfg:FrozenHoldout) {
  if(!finite(cfg.trainingLabelsAvailableThrough,cfg.holdoutStart,cfg.holdoutEnd,cfg.evidenceAsOf,cfg.embargoMs)||
    cfg.embargoMs<0||cfg.trainingLabelsAvailableThrough+cfg.embargoMs>cfg.holdoutStart||
    cfg.holdoutStart>=cfg.holdoutEnd||cfg.holdoutEnd>cfg.evidenceAsOf||!Number.isSafeInteger(cfg.seed)||
    !Number.isInteger(cfg.draws)||cfg.draws<100||cfg.draws>5000)throw Error("Invalid chronological holdout manifest");
  const groups=new Map<string,ResearchRow[]>(), seen=new Set<string>();
  const excluded:Record<string,number>={};
  for(const r of rows){
    const key=JSON.stringify([r.asset,r.checkpoint,r.modelVersion]);
    const identity=JSON.stringify([key,r.ticker,r.windowStart]);
    if(seen.has(identity))throw Error("Duplicate asset/checkpoint/model/window identity");
    seen.add(identity);
    let reason="";
    if(!r.asset||!r.ticker||!r.modelVersion||![3,6,9,12].includes(r.checkpoint))reason="invalid_identity";
    else if(!finite(r.windowStart,r.windowEnd,r.capturedAt,r.settledAt,r.modelAsOf)||r.windowEnd-r.windowStart!==15*MIN||
      r.windowStart<cfg.holdoutStart||r.windowEnd>cfg.holdoutEnd||r.modelAsOf>cfg.trainingLabelsAvailableThrough||
      r.capturedAt<r.windowStart+r.checkpoint*MIN||r.capturedAt>r.windowStart+r.checkpoint*MIN+5000||
      r.capturedAt>=r.windowEnd||r.settledAt<r.windowEnd||r.settledAt>cfg.evidenceAsOf)reason="chronology_or_unavailable_label";
    else if(r.missed||!r.feedFresh||r.quoteAgeMs===null||!finite(r.quoteAgeMs)||r.quoteAgeMs<0||r.quoteAgeMs>4000)reason="missed_or_stale";
    else if(!prob(r.modelPUp)||!prob(r.baselinePUp)||(r.marketPYes!==null&&!prob(r.marketPYes))||
      !["YES","NO"].includes(r.officialResult)||!["UP","DOWN"].includes(r.yesDirection))reason="invalid_probability_or_official_result";
    if(reason){excluded[reason]=(excluded[reason]??0)+1;continue;}
    const group=groups.get(key)??[];group.push(r);groups.set(key,group);
  }
  const diagnostics=[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,group])=>{
    group.sort((a,b)=>a.windowStart-b.windowStart||a.ticker.localeCompare(b.ticker));
    const {asset,checkpoint,modelVersion}=group[0]!;
    const y=(r:ResearchRow):0|1=>Number((r.officialResult==="YES")===(r.yesDirection==="UP")) as 0|1;
    const model=binaryDiagnostics(group.map(r=>({p:r.modelPUp,y:y(r)})));
    const baseline=binaryDiagnostics(group.map(r=>({p:r.baselinePUp,y:y(r)})));
    const marketRows=group.filter(r=>r.marketPYes!==null);
    const pairs=(rs:ResearchRow[],reference:(r:ResearchRow)=>number)=>rs.map(r=>({day:Math.floor(r.windowStart/DAY),model:r.modelPUp,reference:reference(r),y:y(r)}));
    const market=marketRows.length?binaryDiagnostics(marketRows.map(r=>({p:r.yesDirection==="UP"?r.marketPYes!:1-r.marketPYes!,y:y(r)}))):null;
    const matchedModel=marketRows.length?binaryDiagnostics(marketRows.map(r=>({p:r.modelPUp,y:y(r)}))):null;
    return {asset,checkpoint,modelVersion,n:group.length,independentWindows:new Set(group.map(r=>r.windowStart)).size,model,baseline,
      brierSkillVsBaseline:baseline.rawBrier>0?1-model.rawBrier/baseline.rawBrier:null,pairedBaseline:pairedDayBootstrap(pairs(group,r=>r.baselinePUp),cfg.seed,cfg.draws),
      marketMatchedCount:marketRows.length,market,matchedModel,brierSkillVsMarket:market&&matchedModel&&market.rawBrier>0?1-matchedModel.rawBrier/market.rawBrier:null,
      pairedMarket:pairedDayBootstrap(pairs(marketRows,r=>r.yesDirection==="UP"?r.marketPYes!:1-r.marketPYes!),cfg.seed,cfg.draws)};
  });
  return {status:"RESEARCH_ONLY" as const,excluded,diagnostics};
}
