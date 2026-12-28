import type { Admin } from "@/lib/desk/server/admin";
import { iso } from "@/lib/desk/server/admin";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { readTelegramStatus } from "./telegram.server";
import { kalshiReviewLink } from "./market-review-link";
import { HELP_TEXT,type Command } from "./telegram-commands";
const central=(s:string|null|undefined)=>s?fmtCentralTimestamp(Date.parse(s)):"Unavailable";
const unavailable="Horizon research data is temporarily unavailable. No current forecast or action can be inferred.";
const assets=["BTC","ETH","SOL","XRP","DOGE"];
const marks=[3,6,9,12];
// Explain known gate codes, never forward free-form provider or database text.
function recordedGateExplanation(gate:unknown,missed:boolean,reason:unknown):string{
  if(missed||gate==="missed")return "The scheduled check missed its capture deadline.";
  switch(gate){
    case "feed":return reason==="Kalshi market quote older than four seconds at evidence completion"
      ?"The recorded Kalshi quote was too old when the check finished."
      :"Required live price evidence was missing, too old, or disagreed.";
    case "rules":return "The official contract rules were not verified.";
    case "reference":return "The official price to beat was not available.";
    case "closed":return "The round was already closed.";
    case "features":return "Recent price history was incomplete.";
    case "validation":return "A tested, validated model was not available.";
    case "window":return "The check was outside the paper-entry time window.";
    case "anomaly":return "A data integrity safety check blocked entry.";
    case "drift":return "A model stability safety check blocked entry.";
    case "accuracy":return "The accuracy safety check blocked entry.";
    case "quotes":return "Verified quote or fee information was unavailable.";
    case "edge":return "The estimated advantage after costs was below the minimum.";
    default:return "No additional verified reason was recorded.";
  }
}
export async function commandReply(admin:Admin,command:Command,now:number):Promise<string>{
  const base="https://horizon-observatory.onrender.com";
  if(command.name==="help")return HELP_TEXT;
  if(command.name==="test")return "✅ Horizon interactive test. Telegram requested sound or vibration. Paper research only.";
  if(command.name==="quiet"){
    const s=await readTelegramStatus(undefined);
    return `Quiet hours: ${s.quietHours?"10 PM–7 AM Central":"off"}; critical override ${s.criticalOverride?"on":"off"}. Command replies are silent except /test. Settings: ${base}/desk/alerts-notifications`;
  }
  if(command.name==="status"){
    // The primary-key scan avoids sorting/filtering the entire growing worker
    // ledger. Bound the result and report missing task receipts honestly.
    const [s,r]=await Promise.all([readTelegramStatus(admin),admin.from("worker_runs").select("task,started_at,finished_at,ok").order("id",{ascending:false}).limit(120).abortSignal(AbortSignal.timeout(3500))]);
    const names:Record<string,string>={spot_ingest:"Stored prices",paper_checkpoint:"Paper checks",paper_settle:"Official settlements",paper_history:"Historical outcomes"};
    const lines=Object.entries(names).map(([task,name])=>{
      const row=!r.error?r.data?.find(x=>x.task===task):null;
      return row?`${name}: ${row.ok===true?"last run completed":row.ok===false?"last run failed":"not confirmed complete"} · ${central(row.started_at)}`
        :`${name}: ${r.error?"receipt lookup unavailable":"not found among latest 120 worker receipts"}`;
    });
    return ["Horizon status · paper only",...lines,`Telegram automatic: ${s.automatic&&s.configured?"enabled":"not enabled"}; last accepted: ${s.ledgerReady?central(s.lastSentAt):"delivery ledger unavailable"}`,"A completed worker does not prove every input is fresh.",base+"/desk/system-health"].join("\n");
  }
  if(command.name==="signal"){
    const asset=command.asset??"BTC";
    const {data,error}=await admin.from("records").select("ticker,scheduled_at,captured_at,missed,window_end,p_up_calibrated,p_up_baseline,model_validated,direction,signal,gate,reason").eq("kind","prediction").eq("asset",asset).lte("scheduled_at",iso(now)).order("window_end",{ascending:false}).order("minute",{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(2500)).maybeSingle();
    if(error)return unavailable;
    if(!data)return `Horizon ${asset} · no recorded checkpoint available. WAIT. ${base}/`;
    const p=data.model_validated?data.p_up_calibrated:data.p_up_baseline;
    const valid=typeof p==="number"&&Number.isFinite(p)&&p>=0&&p<=1&&!data.missed;
    // Match the recorded forecast's existing display bounds, without changing
    // its probability, eligibility, model, or stored data.
    const shown=valid?Math.min(.99,Math.max(.01,p)):null;
    const end=Date.parse(data.window_end);
    const windowState=!Number.isFinite(end)?"Round closing time could not be verified."
      :end<=now?"This round has already ended.":end-now>900000?"Round timing could not be verified.":"This round is still open.";
    return [`Horizon ${asset} · latest recorded checkpoint`,`Checked: ${central(data.captured_at)} · window ends: ${central(data.window_end)}`,windowState,
      shown!==null?`Recorded estimate: ${shown>=.5?"UP":"DOWN"} · P(UP) ${(shown*100).toFixed(1)}% (${data.model_validated?"recorded model":"unvalidated baseline"})`:"No usable recorded estimate.",
      `Why WAIT: ${recordedGateExplanation(data.gate,data.missed,data.reason)}`,
      "WAIT for a fresh verified forecast. This is historical evidence, not a quote or trade instruction.", kalshiReviewLink(asset,data.ticker)??base+"/"].join("\n");
  }
  if(command.name==="results"){
    // Only the fields necessary to score a recorded result are read. Never
    // download bulky historical feature/input JSON to make a phone reply.
    let query=admin.from("records").select("ticker,window_start,minute,direction,official_direction,official_result").eq("kind","prediction").eq("missed",false).in("asset",assets).in("minute",marks).in("official_result",["YES","NO"]).in("official_direction",["UP","DOWN"]).in("direction",["UP","DOWN"]).order("window_end",{ascending:false}).order("minute",{ascending:false}).limit(100);
    let paper=admin.from("records").select("ticker,window_start,minute,side,signal,entry_price,fees,net_pnl,official_result").eq("kind","paper").eq("minute",11).eq("missed",false).in("asset",assets).in("official_result",["YES","NO"]).in("signal",["ENTER YES","ENTER NO"]).order("window_end",{ascending:false}).limit(100);
    if(command.asset){query=query.eq("asset",command.asset);paper=paper.eq("asset",command.asset);}
    const [guesses,entries]=await Promise.allSettled([query.abortSignal(AbortSignal.timeout(1800)),paper.abortSignal(AbortSignal.timeout(1800))]);
    const unique=<T extends {ticker:string;window_start:string;minute:number}>(rows:T[])=>[...new Map(rows.map(r=>[`${r.ticker}|${r.window_start}|${r.minute}`,r])).values()];
    const guessRows=guesses.status==="fulfilled"&&!guesses.value.error?guesses.value.data:null;
    const entryRows=entries.status==="fulfilled"&&!entries.value.error?entries.value.data:null;
    const scored=unique(guessRows??[]).filter(r=>(r.official_result==="YES"||r.official_result==="NO")&&["UP","DOWN"].includes(r.direction??"")&&["UP","DOWN"].includes(r.official_direction??""));
    const net=unique(entryRows??[]).filter(r=>(r.official_result==="YES"||r.official_result==="NO")&&(r.side==="YES"||r.side==="NO")&&r.signal===`ENTER ${r.side}`&&typeof r.entry_price==="number"&&Number.isFinite(r.entry_price)&&typeof r.fees==="number"&&Number.isFinite(r.fees)).map(r=>r.net_pnl).filter((x):x is number=>typeof x==="number"&&Number.isFinite(x));
    const right=scored.filter(r=>r.direction===r.official_direction).length,pnl=net.reduce((sum,v)=>sum+v,0);
    return [`Recent scored research · ${command.asset??"all core coins"}`,
      !guessRows?"Scored-checkpoint lookup unavailable.":scored.length?`${right} right out of ${scored.length} latest scored checkpoints (${(100*right/scored.length).toFixed(1)}%).`:"No matching scored checks.",
      !entryRows?"Automatic paper result lookup unavailable.":net.length?`Latest ${net.length} scored automatic paper entries: ${pnl<0?"−":"+"}$${Math.abs(pnl).toFixed(2)} net after recorded costs.`:"No matching scored automatic paper entries; profit/loss unavailable.",
      "Includes baseline forecasts; checkpoints in a round are not independent. Paper results are not actual returns or validated model performance.",base+"/desk/track-record"].join("\n");
  }

  if(command.name==="misses"){
    const end=Math.floor(now/60000)*60000,start=end-3600000;
    const {data,error}=await admin.from("records").select("asset,minute,window_start,scheduled_at,missed").eq("kind","prediction").gte("scheduled_at",iso(start)).lt("scheduled_at",iso(end)).gt("window_end",iso(start)).lt("window_end",iso(end+900000)).limit(500).abortSignal(AbortSignal.timeout(2500));
    if(error||!data||data.length>=500)return unavailable;
    const due=new Set<string>();
    for(let w=Math.floor(start/900000)*900000;w<end;w+=900000)for(const m of marks){const t=w+m*60000;if(t>=start&&t<end)for(const a of assets)due.add(`${w}|${m}|${a}`);}
    let missed=0,recorded=0,duplicates=0;const seen=new Set<string>();
    for(const r of data){const k=`${Date.parse(r.window_start)}|${r.minute}|${r.asset}`;if(!due.has(k))continue;if(seen.has(k)){duplicates++;continue;}seen.add(k);recorded++;if(r.missed)missed++;}
    return [`Horizon last completed hour · ${central(iso(start))} to ${central(iso(end))}`,`Expected ${due.size}; recorded ${recorded}; explicit misses ${missed}; absent ${due.size-recorded}; duplicates ${duplicates}.`,"No estimate during a valid abstention is not automatically a missed check.",base+"/desk/minute-intelligence"].join("\n");
  }
  return HELP_TEXT;
}
