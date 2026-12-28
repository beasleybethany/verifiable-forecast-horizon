import type { Admin } from "@/lib/desk/server/admin";
import { iso } from "@/lib/desk/server/admin";
import { MIN_NET_EDGE, DEFAULT_CONFIG } from "@/lib/desk/forecast";
import { ASSETS } from "@/lib/desk/assets";
import { kalshiPublicCooldownMs } from "@/lib/kalshi.server";
import { databaseAlertLedger, dispatchTelegram, telegramConfiguration } from "./telegram.server";
import type { AlertEvent } from "./telegram-policy";
import { kalshiReviewLink } from "./market-review-link";
import { loadHealthAlertEvents } from "@/lib/desk/health-alert-events.server";
import type { HealthEvent } from "@/lib/desk/health-alert-events";

const core = new Set<string>(ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id));
const MINUTE=60000;
const windowStart=(now:number)=>Math.floor(now/900000)*900000;
type SavedPaperSignal = { ticker:string; asset:string; kind:string; minute:number; scheduled_at:string; captured_at:string; window_end:string; missed:boolean; model_validated:boolean; signal:string; gate:string|null; rules_sha256:string|null; probability:number|null; direction:string|null; edge:number|null; side:string|null; entry_price:number|null; fees:number|null; inputs:unknown };
const finite=(x:unknown): x is number => typeof x==="number"&&Number.isFinite(x);

/** Notify the actual saved hypothetical paper entry, not a fresh live quote.
 * The original engine already verified the quote/evidence at capture.
 * Never revive an old signal or manufacture a live estimate from this row.
 */
export function savedPaperAlert(row:SavedPaperSignal,now:number): AlertEvent|null {
  const obs=Date.parse(row.captured_at), close=Date.parse(row.window_end), scheduled=Date.parse(row.scheduled_at);
  const seconds=(close-now)/1000;
  const inputs=row.inputs&&typeof row.inputs==="object"&&!Array.isArray(row.inputs)?row.inputs as Record<string,unknown>:{};
  const pUp=inputs["pUp"];
  if(!core.has(row.asset)||row.kind!=="paper"||row.minute!==11||row.missed||row.model_validated!==true||
      row.gate!==null||!row.rules_sha256||!/^KX(BTC|ETH|SOL|XRP|DOGE)15M-[A-Z0-9-]+$/.test(row.ticker)||
      !finite(obs)||!finite(close)||!finite(scheduled)||obs<scheduled||obs-scheduled>55000||scheduled!==close-4*MINUTE||
      obs>now||now-obs>30_000||seconds<DEFAULT_CONFIG.targetMinSec||seconds>DEFAULT_CONFIG.targetMaxSec||
      (row.side!=="YES"&&row.side!=="NO")||row.signal!==`ENTER ${row.side}`||!finite(row.edge)||row.edge<MIN_NET_EDGE||
      !finite(row.probability)||row.probability<0||row.probability>1||!finite(pUp)||pUp<0||pUp>1||
      !finite(row.entry_price)||row.entry_price<=0||row.entry_price>=1||!finite(row.fees)||row.fees<0||row.entry_price+row.fees>1)return null;
  const pace=`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,"0")}`;
  const review=kalshiReviewLink(row.asset,row.ticker);
  const text=`🔔 HORIZON RECORDED PAPER SIGNAL · ${row.asset}
Estimated finish: ${pUp>=0.5?"UP":"DOWN"} · P(UP) ${(pUp*100).toFixed(1)}%
Simulated side: ${row.side} · saved ask ${(row.entry_price*100).toFixed(2)}¢ · recorded net edge +${(row.edge*100).toFixed(1)}% · ${pace} left
Captured ${new Date(obs).toISOString()}. Paper only; not a current executable quote.${review?`
Review or ignore: ${review}
You must place any real order yourself.`:""}`;
  return {eventId:`signal:${row.ticker}`,kind:"signal",text};
}

export function kalshiCooldownAlert(now:number,remainingMs:number):AlertEvent|null{
  if(!finite(remainingMs)||remainingMs<=60_000)return null;
  return {eventId:`health:kalshi429:${windowStart(now)}`,kind:"health",
    text:`⚠️ HORIZON HEALTH · Kalshi HTTP 429 cooldown has ${Math.ceil(remainingMs/1000)}s remaining. Research checks may be unavailable; no orders.`};
}

export function healthDeliveryCandidates(events:readonly HealthEvent[],now:number):AlertEvent[]{
  const out:AlertEvent[]=[];
  const late=new Map<number,{received:number;pending:number}>();
  for(const e of events){
    if(e.kind==="checkpoint_misses"&&now-e.secondAt>=0&&now-e.secondAt<10*MINUTE){
      // Recent incident-start only; avoid retrigger as a long streak rolls beyond query lookback.
      out.push({eventId:`health:${e.id}`,kind:"health",text:`⚠️ HORIZON HEALTH · All 5 core assets have two consecutive recorded minute-${e.mark} checkpoint misses. Cause not yet verified. No signal should be inferred.`});
    }else if(e.kind==="official_settlement_received_late"||e.kind==="settlement_ledger_pending"){
      const counts=late.get(e.closeAt)??{received:0,pending:0};
      if(e.kind==="official_settlement_received_late")counts.received++;else counts.pending++;
      late.set(e.closeAt,counts);
    }
  }
  for(const [close,c] of late)out.push({eventId:`health:late-settlement:${close}`,kind:"health",
    text:`⚠️ HORIZON HEALTH · Window ${iso(close)}: ${c.received} official finalized settlement receipt(s) recorded over 2 minutes after close; ${c.pending} contract(s) still pending in Horizon's ledger. Recording delay does not prove provider delay.`});
  return out;
}
/** After ordinary capture/settlement/ingest only; no precision invocation, no provider reads.
 * Strict time budget and at most one new outbound attempt per ordinary run.
 */
export async function runPaperPhoneAlerts(admin:Admin,startedAt:number,allowSignals:boolean){
  if(!telegramConfiguration().credentials||!telegramConfiguration().automatic)return {status:"disabled"};
  const deadline=windowStart(startedAt)+Math.floor((startedAt%900000)/MINUTE+1)*MINUTE;
  if(deadline-Date.now()<14000)return {status:"insufficient_budget"};
  const ledger=databaseAlertLedger(admin);
  const candidates:AlertEvent[]=[];
  const cooldown=kalshiCooldownAlert(Date.now(),kalshiPublicCooldownMs());
  if(cooldown)candidates.push(cooldown);
  // Current minute 11's saved rows only. Read-only and only if earlier stages succeeded.
  if(allowSignals && new Date(startedAt).getUTCMinutes()%15===11){
    const scheduled=windowStart(startedAt)+11*MINUTE;
    const {data,error}=await admin.from("records").select("ticker,asset,kind,minute,scheduled_at,captured_at,window_end,missed,model_validated,signal,gate,rules_sha256,probability,direction,edge,side,entry_price,fees,inputs")
      .eq("kind","paper").eq("minute",11).eq("scheduled_at",iso(scheduled)).eq("missed",false).eq("model_validated",true).in("signal",["ENTER YES","ENTER NO"]).limit(5).abortSignal(AbortSignal.timeout(1800));
    if(!error){
      const signals=(data??[]).flatMap(row=>{const event=savedPaperAlert(row,Date.now());return event?[event]:[];});
      // One push for the complete qualifying paper cohort instead of a burst of five.
      if(signals.length)candidates.unshift({eventId:`signal:window:${windowStart(startedAt)+900000}`,kind:"signal",text:signals.map(e=>e.text).join("\n\n")});
    }
  }
  if(deadline-Date.now()>=12000) {
    const health=await loadHealthAlertEvents(admin,Date.now());
    candidates.push(...healthDeliveryCandidates(health.events,Date.now()));
  }
  for(const event of candidates){
    if(deadline-Date.now()<9500)return {status:"insufficient_budget"};
    if(event.kind==="signal"){
      // Keep the original entry window as a hard deadline even if ledger queries took time.
      const close=windowStart(startedAt)+900000;
      if((close-Date.now())/1000<DEFAULT_CONFIG.targetMinSec)continue;
    }
    const outcome=await dispatchTelegram(event,ledger);
    if(outcome!=="duplicate")return {status:outcome};
  }
  return {status:"no_new_alert"};
}
