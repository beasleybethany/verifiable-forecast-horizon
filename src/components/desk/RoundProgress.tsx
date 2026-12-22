import {DEFAULT_CONFIG} from "@/lib/desk/forecast";
import {fmtClock} from "@/lib/desk/format";
import {SITE_COPY} from "@/lib/desk/site-copy";
import type {MarketView} from "@/lib/desk/types";
const DURATION=900_000;
export function roundTiming(windowStart:number,windowEnd:number,now:number){
  if(![windowStart,windowEnd,now].every(Number.isFinite)||windowEnd-windowStart!==DURATION||now<windowStart||now>=windowEnd)return null;
  const left=windowEnd-now, elapsed=now-windowStart;
  const open=left<=DEFAULT_CONFIG.targetMaxSec*1000&&left>=DEFAULT_CONFIG.targetMinSec*1000;
  return {elapsed,left,percent:elapsed/DURATION*100,open,early:left>DEFAULT_CONFIG.targetMaxSec*1000,
    zoneStart:(DURATION-DEFAULT_CONFIG.targetMaxSec*1000)/DURATION*100,zoneWidth:(DEFAULT_CONFIG.targetMaxSec-DEFAULT_CONFIG.targetMinSec)*1000/DURATION*100};
}
export function RoundProgress({contract,now}:{contract:MarketView|null;now:number}){
  const timing=contract?roundTiming(contract.windowStart,contract.windowEnd,now):null;
  if(!timing)return <p className="quick-quote-caption">{SITE_COPY.home.timerUnknown}</p>;
  const explanation=timing.open?SITE_COPY.home.windowOpen:timing.early?SITE_COPY.home.windowEarly:SITE_COPY.home.windowLate;
  return <section className="round-progress" aria-label={SITE_COPY.home.roundProgress}>
    <div className="flex items-center justify-between gap-2 text-xs"><span>{SITE_COPY.home.roundProgress}</span><strong className="desk-num">{fmtClock(timing.left)} left</strong></div>
    <div role="progressbar" aria-label="Time elapsed in the verified round" aria-valuemin={0} aria-valuemax={900} aria-valuenow={Math.floor(timing.elapsed/1000)} aria-valuetext={fmtClock(timing.left)+" remaining. "+explanation}
      className="round-progress-track">
      <span className="round-progress-window" style={{left:timing.zoneStart+"%",width:timing.zoneWidth+"%"}} aria-hidden="true"/>
      <span className="round-progress-marker" style={{left:timing.percent+"%"}} aria-hidden="true"/>
    </div>
    <p className="quick-quote-caption">{explanation}</p>
  </section>;
}
