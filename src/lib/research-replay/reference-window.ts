// Offline evidence for a rules-verified reference stream, never an official outcome.
export type ReferenceSecond = {indexId:string;sourceTsMs:number;value:number};

/** Require all exact source seconds. A conflicting duplicate or one missing tick fails closed. */
export function closingMinuteCoverage(ticks:readonly ReferenceSecond[], verifiedIndex:string, close:number) {
  if(!verifiedIndex || !Number.isSafeInteger(close) || close<60_000 || close%900_000!==0)return null;
  const values=new Map<number,number>();
  for(const tick of ticks){
    if(tick.indexId!==verifiedIndex || tick.sourceTsMs<=close-60_000 || tick.sourceTsMs>close)continue;
    if(!Number.isSafeInteger(tick.sourceTsMs)||tick.sourceTsMs%1000!==0||
      !Number.isFinite(tick.value)||tick.value<=0)return null;
    const old=values.get(tick.sourceTsMs);
    if(old!==undefined&&old!==tick.value)return null;
    values.set(tick.sourceTsMs,tick.value);
  }
  const count=values.size;
  const sum=[...values.values()].reduce((a,b)=>a+b,0);
  if(!Number.isFinite(sum))return null;
  return {indexId:verifiedIndex,close,count,missing:60-count,
    researchAverage:count===60 ? sum/60 : null};
}
