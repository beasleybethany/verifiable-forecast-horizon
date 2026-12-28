// Descriptive out-of-sample calibration on stored, official settled predictions.
// Keep one fixed checkpoint per window and one model version per asset.
export type CalibrationRecord = {
  asset: string; ticker: string; kind: string; minute: number; missed: boolean;
  probability: number | null; official_result: string; model_version: string;
  rules_sha256: string | null; window_start: string; window_end: string;
  scheduled_at: string; captured_at: string; settled_at: string | null;
  yes_ask?: number | null; no_ask?: number | null;
};
// Kalshi's binary book makes a NO ask equivalent to a YES bid at 1 - NO ask.
export function recordedMarketMidpoint(yesAsk: number | null | undefined, noAsk: number | null | undefined): number | null {
  if (typeof yesAsk !== "number" || typeof noAsk !== "number" ||
      !Number.isFinite(yesAsk) || !Number.isFinite(noAsk) ||
      yesAsk <= 0 || noAsk <= 0 || yesAsk >= 1 || noAsk >= 1 ||
      yesAsk + noAsk < 1 - 1e-9) return null;
  return (yesAsk + (1 - noAsk)) / 2;
}

/** Descriptive matched-sample skill; zero market error makes the ratio undefined. */
export function matchedBrierSkill(n: number, model: number | null, market: number | null): number | null {
  if (!Number.isSafeInteger(n) || n < 30 || model === null || market === null ||
      !Number.isFinite(model) || !Number.isFinite(market) || model < 0 || model > 1 || market <= 0 || market > 1) return null;
  return 1 - model / market;
}

export const CALIBRATION_MARKS = [3,6,9,12] as const;
export type CalibrationMark = (typeof CALIBRATION_MARKS)[number];
export function liveCalibration(records: readonly CalibrationRecord[], asset: string, minute: CalibrationMark = 12) {
  const eligible=records.filter(row=>{
    const p=row.probability, start=Date.parse(row.window_start), end=Date.parse(row.window_end),
      captured=Date.parse(row.captured_at), scheduled=Date.parse(row.scheduled_at), settled=Date.parse(row.settled_at??"");
    return row.asset===asset&&row.kind==="prediction"&&row.minute===minute&&!row.missed&&
      p!==null&&Number.isFinite(p)&&p>=0&&p<=1&&["YES","NO"].includes(row.official_result)&&
      /^[a-f0-9]{64}$/i.test(row.rules_sha256??"")&&end-start===900_000&&scheduled===start+minute*60_000&&
      captured>=scheduled&&captured<=scheduled+5000&&captured<end&&settled>=end&&!!row.model_version;
  }).sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at));
  const version=eligible[0]?.model_version??null;
  const byTicker=new Map<string,CalibrationRecord[]>();
  for(const row of eligible) if(row.model_version===version) byTicker.set(row.ticker,[...(byTicker.get(row.ticker)??[]),row]);
  const rows=[...byTicker.values()].filter(group=>group.length===1).map(group=>group[0]!).slice(0,500);
  const bins=Array.from({length:10},(_,i)=>({label:`${i*10}–${(i+1)*10}%`,n:0,prob:0,yes:0}));
  let brier=0, correct=0, pairedCount=0, pairedForecastError=0, pairedMarketError=0;
  for(const row of rows){
    const p=row.probability!, y=row.official_result==="YES"?1:0;
    brier+=(p-y)**2;
    // A fair comparison uses the asks and forecast saved in this same row,
    // never quote data from another mark or from after settlement.
    const midpoint=recordedMarketMidpoint(row.yes_ask,row.no_ask);
    if(midpoint!==null){
      pairedCount++;
      pairedForecastError+=(p-y)**2;
      pairedMarketError+=(midpoint-y)**2;
    }
    correct+=Number((p>=0.5?1:0)===y);
    const bin=bins[Math.min(9,Math.floor(p*10))]!;
    bin.n++;bin.prob+=p;bin.yes+=y;
  }
  return {version,n:rows.length,ece:rows.length?bins.reduce((sum,b)=>sum+Math.abs(b.prob-b.yes),0)/rows.length:null,brier:rows.length?brier/rows.length:null,accuracy:rows.length?correct/rows.length:null,
    paired:{n:pairedCount,missing:rows.length-pairedCount,
      forecastBrier:pairedCount?pairedForecastError/pairedCount:null,
      marketBrier:pairedCount?pairedMarketError/pairedCount:null},
    bins:bins.filter(b=>b.n>0).map(b=>({label:b.label,n:b.n,predicted:b.prob/b.n,actual:b.yes/b.n}))};
}
