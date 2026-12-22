import {useMemo} from "react";
import {liveCalibration,type CalibrationRecord,MIN_DESCRIPTIVE_WINDOWS} from "@/lib/desk/live-calibration";
import {MODEL_CONFIG} from "@/lib/desk/model";
import {SITE_COPY} from "@/lib/desk/site-copy";
type State="pending"|"error"|"success";
export function ResearchReadiness({rows,asset,status,validated}:{rows:readonly CalibrationRecord[];asset:string;status:State;validated:boolean}){
  const stats=useMemo(()=>status==="success"?liveCalibration(rows,asset):null,[rows,asset,status]);
  const sample=stats?.paired.n??null;
  return <section className="desk-card research-readiness space-y-2" aria-label={SITE_COPY.home.comparison}>
    <h3 className="font-semibold">{SITE_COPY.home.comparison}</h3>
    <p className="text-sm font-medium">{validated?"Current model reports passed validation.":"No currently verified validated model; no qualifying automatic signal."}</p>
    {sample===null?<p role="status" className="text-xs text-muted-foreground">{status==="pending"?"Checking recorded results…":"Comparison history unavailable. Progress is unknown."}</p>:
      <><div className="flex flex-wrap justify-between gap-2 text-xs"><span>Matched finished rounds for a first comparison</span><strong className="desk-num">{sample} / {MIN_DESCRIPTIVE_WINDOWS}</strong></div>
      <progress className="research-readiness-bar" aria-label="Matched rounds toward descriptive comparison" value={Math.min(sample,MIN_DESCRIPTIVE_WINDOWS)} max={MIN_DESCRIPTIVE_WINDOWS}/>
      <p className="text-xs text-muted-foreground">{sample<MIN_DESCRIPTIVE_WINDOWS?"Too few matched rounds for a descriptive comparison.":"Enough matched rounds to show descriptive scores, not proof of reliability."} These are one on-time minute-12 forecast and a usable saved market price per official settled window, not paper wins. </p></>}
    <p className="text-xs text-muted-foreground">Model validation is separate: at least {MODEL_CONFIG.minSamples} eligible training samples, {MODEL_CONFIG.minWindows} windows and {MODEL_CONFIG.folds} test folds, plus the accuracy and safety checks. The comparison bar never enables an entry.</p>
    <a className="inline-flex min-h-11 items-center text-sm underline" href="/desk/research-laboratory">See model testing evidence</a>
  </section>;
}
