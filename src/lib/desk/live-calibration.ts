// Descriptive out-of-sample calibration on stored, official settled predictions.
// Keep one fixed checkpoint per window and one model version per asset.
export type CalibrationRecord = {
  asset: string; ticker: string; kind: string; minute: number; missed: boolean;
  probability: number | null; official_result: string; model_version: string;
  rules_sha256: string | null; window_start: string; window_end: string;
  scheduled_at: string; captured_at: string; settled_at: string | null;
};
export function liveCalibration(records: readonly CalibrationRecord[], asset: string) {
  const eligible=records.filter(row=>{
    const p=row.probability, start=Date.parse(row.window_start), end=Date.parse(row.window_end),
      captured=Date.parse(row.captured_at), scheduled=Date.parse(row.scheduled_at), settled=Date.parse(row.settled_at??"");
    return row.asset===asset&&row.kind==="prediction"&&row.minute===12&&!row.missed&&
      p!==null&&Number.isFinite(p)&&p>=0&&p<=1&&["YES","NO"].includes(row.official_result)&&
      /^[a-f0-9]{64}$/i.test(row.rules_sha256??"")&&end-start===900_000&&scheduled===start+720_000&&
      captured>=scheduled&&captured<=scheduled+5000&&captured<end&&settled>=end&&!!row.model_version;
  }).sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at));
  const version=eligible[0]?.model_version??null;
  const byTicker=new Map<string,CalibrationRecord[]>();
  for(const row of eligible) if(row.model_version===version) byTicker.set(row.ticker,[...(byTicker.get(row.ticker)??[]),row]);
  const rows=[...byTicker.values()].filter(group=>group.length===1).map(group=>group[0]!).slice(0,500);
  const bins=Array.from({length:10},(_,i)=>({label:`${i*10}–${(i+1)*10}%`,n:0,prob:0,yes:0}));
  let brier=0, correct=0;
  for(const row of rows){
    const p=row.probability!, y=row.official_result==="YES"?1:0;
    brier+=(p-y)**2;
    correct+=Number((p>=0.5?1:0)===y);
    const bin=bins[Math.min(9,Math.floor(p*10))]!;
    bin.n++;bin.prob+=p;bin.yes+=y;
  }
  return {version,n:rows.length,brier:rows.length?brier/rows.length:null,accuracy:rows.length?correct/rows.length:null,
    bins:bins.filter(b=>b.n>0).map(b=>({label:b.label,n:b.n,predicted:b.prob/b.n,actual:b.yes/b.n}))};
}
