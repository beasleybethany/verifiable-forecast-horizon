import {getAdmin,type Admin,iso} from "@/lib/desk/server/admin";
import {ASSETS} from "@/lib/desk/assets";
import {MIN_NET_EDGE,DEFAULT_CONFIG} from "@/lib/desk/forecast";
import {readTelegramStatus,dispatchTelegram,databaseAlertLedger,telegramConfiguration} from "./telegram.server";
import {centralQuietHours} from "./telegram-policy";
import {authenticWebhook,parseOwnerCommand,type OwnerCommand} from "./telegram-commands-policy.server";
const headers={"Cache-Control":"no-store"};
const baseUrl="https://verifiable-forecast-horizon-five.vercel.app";
const core=ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id);
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
const humanGate:Record<string,string>={rules:"Contract rules unverified",reference:"Official reference unavailable",closed:"Window closed",validation:"Model validation unavailable",feed:"Fresh market or exchange data unavailable or inconsistent",window:"Outside eligibility window",edge:"Insufficient net edge",quotes:"Quote or fee unavailable",features:"Features incomplete",anomaly:"Model anomaly safeguard",drift:"Model drift safeguard",accuracy:"Accuracy safeguard",missed:"Capture marked missed"};
const usd=(n:number)=>`${n<0?"−":n>0?"+":""}$${Math.abs(n).toFixed(4)}`;
const help="Horizon Observatory • read-only paper research.\n/status · /signal BTC|ETH|SOL|XRP|DOGE · /misses · /results · /quiet · /test. No real orders or account actions.";

export function formatRecordedSignal(r:Record<string,unknown>,asset:string){
  const stamp=typeof r["captured_at"]==="string"&&Number.isFinite(Date.parse(r["captured_at"]))?r["captured_at"]:"unverified";
  const input=r["inputs"] && typeof r["inputs"]==="object"&&!Array.isArray(r["inputs"])?r["inputs"] as Record<string,unknown>:{};
  const p=input["pUp"],edge=r["edge"],dir=r["direction"];
  const gate=typeof r["gate"]==="string"&&Object.hasOwn(humanGate,r["gate"])?humanGate[r["gate"]]:"Recorded safeguard/decision unavailable";
  const ask=(value:unknown)=>finite(value)&&value>=0&&value<=1?`${(value*100).toFixed(2)}¢`:"unavailable";
  const headline=r["missed"]===true?"recorded miss":typeof r["gate"]==="string"?gate:r["model_validated"]!==true?"Model not validated":gate;
  const entered=r["model_validated"]===true&&r["missed"]===false&&r["gate"]===null&&["ENTER YES","ENTER NO"].includes(String(r["signal"]));
  return [`Horizon · latest recorded ${asset} checkpoint`,`Captured: ${stamp}`,entered?`Recorded paper signal: ${r["signal"]}`:`No live signal claimed · ${headline}`,
    `Recorded direction: ${dir==="UP"||dir==="DOWN"?dir:"unavailable"}`,
    `P(UP): ${finite(p)&&p>=0&&p<=1?(p*100).toFixed(1)+"%":"unavailable"}`,`Saved asks: YES ${ask(r["yes_ask"])} · NO ${ask(r["no_ask"])}`,`Net edge: ${finite(edge)?(edge*100).toFixed(1)+"%":"unavailable"}`,
    "Historical saved evidence, not a fresh executable quote or order.",baseUrl+"/desk/prediction-engine"].join("\n");
}
export type StoredMark={window_end:string;asset:string;kind:string;minute:number;missed:boolean};
export function reconcileRecentMarks(rows:readonly StoredMark[],lastEnd:number){
  const marks=[3,6,9,11,12],expected=new Set<string>(),found=new Map<string,boolean>();
  for(let i=0;i<4;i++)for(const a of core)for(const m of marks)expected.add(`${lastEnd-i*900000}|${a}|${m}`);
  for(const r of rows){
    if((r.minute===11?r.kind!=="paper":r.kind!=="prediction"))continue;
    const key=`${Date.parse(r.window_end)}|${r.asset}|${r.minute}`;
    if(!expected.has(key))continue;
    if(found.has(key))return null; // inconsistent export; no inflated counts
    found.set(key,r.missed===true);
  }
  return marks.map(m=>{const keys=[...expected].filter(k=>k.endsWith("|"+m));return {minute:m,recorded:keys.filter(k=>found.has(k)).length,missed:keys.filter(k=>found.get(k)===true).length,absent:keys.filter(k=>!found.has(k)).length};});
}
async function commandText(admin:Admin,c:OwnerCommand,now:number):Promise<string>{
  switch(c.command){
    case "help":return help;
    case "test":return "✅ Horizon test alert. Telegram was asked to notify audibly. Your phone confirms whether sound or vibration works. No orders.";
    case "quiet":{
      const cfg=telegramConfiguration();
      return `Horizon server quiet hours: ${cfg.quiet?(centralQuietHours(now)?"active now":"not active now"):"disabled"} (10 PM–7 AM Central). Critical health sound override: ${cfg.criticalOverride?"on":"off"}. Manual tests request sound. This command is read-only; preferences change through owner settings.`;
    }
    case "status":{
      const s=await readTelegramStatus(admin);
      return ["Horizon Observatory · delivery status",`Telegram configured: ${s.configured?"yes":"no"}`,`Automatic alerts: ${s.automatic?"on":"off"}`,`Ledger available: ${s.ledgerReady?"yes":"no"}`,`Last accepted: ${s.lastSentAt??"not verified"}`,`Entry window: ${DEFAULT_CONFIG.targetMinSec/60}–${DEFAULT_CONFIG.targetMaxSec/60} min left; minimum net edge ${(MIN_NET_EDGE*100).toFixed(1)} pp`,"Paper-only, no orders.",baseUrl+"/desk/system-health"].join("\n");
    }
    case "signal":{
      const {data,error}=await admin.from("records").select("asset,ticker,captured_at,missed,direction,signal,probability,yes_ask,no_ask,edge,model_validated,gate,inputs")
        .eq("asset",c.asset!).order("captured_at",{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(2000)).maybeSingle();
      return error||!data?`No recorded ${c.asset} checkpoint available. No live signal claimed.`:formatRecordedSignal(data,c.asset!);
    }
    case "misses":{
      const last=Math.floor(now/900000)*900000;
      const {data,error}=await admin.from("records").select("window_end,asset,kind,minute,missed").gte("window_end",iso(last-2700000)).lte("window_end",iso(last)).in("kind",["paper","prediction"]).limit(250).abortSignal(AbortSignal.timeout(2000));
      const a=error||!data||data.length>=250?null:reconcileRecentMarks(data,last);
      return a?["Last four fully closed research windows",...a.map(m=>`Minute ${m.minute}: ${m.missed}/${m.recorded} recorded misses; ${m.absent} absent rows`),"Absence is not a recorded miss.",baseUrl+"/desk/minute-intelligence"].join("\n"):"Checkpoint ledger unavailable or incomplete; no counts inferred.";
    }
    case "results":{
      const {data,error}=await admin.from("records").select("signal,side,missed,net_pnl,fees,official_result,model_validated").eq("kind","paper").order("window_end",{ascending:false}).limit(500).abortSignal(AbortSignal.timeout(2000));
      if(error||!data)return "Paper results unavailable; no profit claim.";
      const scored=data.filter(r=>r.model_validated===true&&!r.missed&&(r.side==="YES"||r.side==="NO")&&r.signal===`ENTER ${r.side}`&&(r.official_result==="YES"||r.official_result==="NO")&&finite(r.net_pnl));
      const net=scored.reduce((s,r)=>s+r.net_pnl!,0);
      const allFees=scored.length>0&&scored.every(r=>finite(r.fees)&&r.fees>=0);
      return ["Horizon model paper results · latest up to 500 automatic checks",`Scored simulations: ${scored.length}`,`Positive: ${scored.filter(r=>r.net_pnl!>0).length} · negative: ${scored.filter(r=>r.net_pnl!<0).length} · zero: ${scored.filter(r=>r.net_pnl===0).length}`,`Saved estimated fees: ${allFees?usd(scored.reduce((s,r)=>s+r.fees!,0)):"unavailable"}`,`Net after saved costs: ${scored.length?usd(net):"unavailable"}`,"Separate from benchmark accuracy and model validation; no actual orders.",baseUrl+"/desk/track-record"].join("\n");
    }
  }
}
async function boundedJson(request:Request):Promise<unknown>{
  const reader=request.body?.getReader();if(!reader)return null;
  const chunks:Uint8Array[]=[];let bytes=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value?.length??0;if(bytes>8192){await reader.cancel();return null;}if(value)chunks.push(value);}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }catch{return null;}finally{reader.releaseLock();}
}
export async function telegramWebhookResponse(request:Request){
  // Deliberate fail-closed: missing/invalid secret or disabled commands do not allow requests.
  if(request.method!=="POST")return Response.json({ok:false},{status:405,headers});
  if(!authenticWebhook(request.headers.get("x-telegram-bot-api-secret-token"),process.env["TELEGRAM_WEBHOOK_SECRET"],process.env["TELEGRAM_COMMANDS_ENABLED"]==="on"))return Response.json({ok:false},{status:403,headers});
  const config=telegramConfiguration();if(!config.credentials)return Response.json({ok:false},{status:503,headers});
  const command=parseOwnerCommand(await boundedJson(request),config.credentials.chatId);
  if(!command)return Response.json({ok:true,ignored:true},{headers});
  try{
    const admin=await getAdmin();
    const text=await commandText(admin,command,Date.now());
    const kind=command.command==="test"?"test":"command";
    const outcome=await dispatchTelegram({eventId:`${kind}:telegram:${command.updateId}`,kind,text},databaseAlertLedger(admin));
    // Never encourage upstream retry for an uncertain outcome after reservation.
    return Response.json({ok:true,delivery:outcome},{headers});
  }catch{return Response.json({ok:true,delivery:"unavailable"},{headers});}
}
