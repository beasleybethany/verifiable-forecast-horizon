import { getAdmin,type Admin } from "@/lib/desk/server/admin";
import { telegramConfiguration } from "./telegram.server";
import { COMMANDS,parseOwnerUpdate,type Command } from "./telegram-commands";
import { commandReply } from "./telegram-command-replies.server";

const headers={"Cache-Control":"no-store"};
const json=(status:number,code:string)=>Response.json({status:code},{status,headers});
const WEBHOOK_URL="https://horizon-observatory.onrender.com/api/telegram/webhook";
const oldWebhook="https://verifiable-forecast-horizon-five.vercel.app/api/telegram/webhook";
const validSecret=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
/** Fixed-length comparison; never log a provided secret or the incoming body. */
export function matchesWebhookSecret(provided:string|null,expected:unknown):boolean{
  if(!validSecret(provided)||!validSecret(expected))return false;
  let difference=0;
  for(let i=0;i<expected.length;i++)difference|=provided.charCodeAt(i)^expected.charCodeAt(i);
  return difference===0;
}
type Credentials={token:string;chatId:string};
type Reservation="reserved"|"duplicate"|"rate_limited"|"unavailable";
type Delivery="sent"|"failed"|"unknown";
type Deps={
  reserve:(id:number,command:Command)=>Promise<Reservation>;
  reply:(command:Command,now:number)=>Promise<string>;
  finish:(id:number,delivery:Delivery)=>Promise<void>;
  fetcher:typeof fetch;
};
async function telegramCall(credentials:Credentials,method:"sendMessage"|"getMe"|"getWebhookInfo"|"setWebhook"|"setMyCommands"|"getMyCommands",body:unknown,fetcher:typeof fetch) {
  try{
    const r=await fetcher(`https://api.telegram.org/bot${credentials.token}/${method}`,{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
      redirect:"error",signal:AbortSignal.timeout(3500)
    });
    const payload=await r.json() as {ok?:boolean; result?:unknown};
    if(r.ok&&payload.ok===true)return {state:"accepted" as const,result:payload.result};
    if(payload.ok===false)return {state:"rejected" as const};
  }catch{/* Never emit provider messages, URLs or credentials. */}
  return {state:"unknown" as const};
}
function dependencies(admin:Admin):Deps{
  return {
    async reserve(id,command){
      try{
        const {data,error}=await admin.rpc("reserve_horizon_telegram_update",{p_update_id:id,p_command:command.name}).abortSignal(AbortSignal.timeout(2000));
        return !error&&(data==="reserved"||data==="duplicate"||data==="rate_limited")?data:"unavailable";
      }catch{return "unavailable";}
    },
    reply:(c,now)=>commandReply(admin,c,now),
    async finish(id,delivery){
      try{await admin.from("horizon_telegram_updates").update({status:delivery,finished_at:new Date().toISOString()}).eq("update_id",id).eq("status","reserved").abortSignal(AbortSignal.timeout(2000));}catch{/* At-most-once delivery: leave reserved if persistence is uncertain. */}
    },
    fetcher:fetch,
  };
}
export async function handleTelegramWebhook(request:Request,deps:Deps,env:NodeJS.ProcessEnv=process.env,now=Date.now()){
  if(request.method!=="POST")return json(405,"method_not_allowed");
  if(!matchesWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"),env["TELEGRAM_WEBHOOK_SECRET"]))return json(403,"forbidden");
  const cfg=telegramConfiguration(env); if(!cfg.credentials)return json(503,"not_configured");
  if(Number(request.headers.get("content-length"))>16384)return json(413,"too_large");
  let body:unknown;
  try{const text=await request.text();if(text.length>16384)return json(413,"too_large");body=JSON.parse(text);}catch{return json(400,"invalid_json");}
  const parsed=parseOwnerUpdate(body,cfg.credentials.chatId,now);
  if(!parsed)return json(200,"ignored");
  let reservation:Reservation;
  try{reservation=await deps.reserve(parsed.id,parsed.command);}catch{return json(503,"ledger_unavailable");}
  if(reservation==="unavailable")return json(503,"ledger_unavailable");
  if(reservation!=="reserved")return json(200,reservation);
  let text:string;
  // A slow query must not leave a reserved command silent indefinitely.
  // The lookup cannot send messages; only the winning result is dispatched.
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    text=await Promise.race([deps.reply(parsed.command,now),new Promise<string>(resolve=>{timer=setTimeout(()=>resolve("Horizon research lookup timed out. Open https://horizon-observatory.onrender.com/desk/track-record for saved results; no current signal can be inferred."),2800);})]);
  }catch{text="Horizon research unavailable. No current signal can be inferred.";}
  finally{if(timer!==undefined)clearTimeout(timer);}
  if(!text||text.length>1800)text="Horizon research reply unavailable. No current signal can be inferred.";
  const outcome=await telegramCall(cfg.credentials,"sendMessage",{chat_id:cfg.credentials.chatId,text,disable_notification:parsed.command.name!=="test",disable_web_page_preview:true},deps.fetcher);
  const result=outcome.state==="accepted"?outcome.result as {message_id?:number}|null:null;
  const delivery:Delivery=outcome.state==="accepted"&&Number.isSafeInteger(result?.message_id)?"sent":outcome.state==="rejected"?"failed":"unknown";
  try{await deps.finish(parsed.id,delivery);}catch{/* Never retry an already reserved send. */}
  return json(200,delivery);
}
export async function telegramWebhookResponse(request:Request){
  if(!matchesWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"),process.env["TELEGRAM_WEBHOOK_SECRET"]))return json(403,"forbidden");
  try{return await handleTelegramWebhook(request,dependencies(await getAdmin()));}catch{return json(503,"ledger_unavailable");}
}
/** Dedicated authenticated configuration endpoint. The target, bot and command
 * scope are fixed: callers cannot redirect the bot or choose recipients. */
export async function configureTelegramWebhook(request:Request,env:NodeJS.ProcessEnv=process.env,fetcher:typeof fetch=fetch){
  if(request.method!=="POST")return json(405,"method_not_allowed");
  const secret=env["TELEGRAM_WEBHOOK_SECRET"];
  if(!matchesWebhookSecret(request.headers.get("x-horizon-telegram-setup-secret"),secret)||!validSecret(secret))return json(403,"forbidden");
  const cfg=telegramConfiguration(env);if(!cfg.credentials)return json(503,"not_configured");
  const me=await telegramCall(cfg.credentials,"getMe",{},fetcher);
  const username=me.state==="accepted"?(me.result as {username?:unknown}|null)?.username:undefined;
  if(typeof username!=="string"||username.toLowerCase()!=="horizonobservatoryalertsbot")return json(409,"bot_identity_unverified");
  const prior=await telegramCall(cfg.credentials,"getWebhookInfo",{},fetcher);
  const url=prior.state==="accepted"?(prior.result as {url?:unknown}|null)?.url:undefined;
  if(typeof url!=="string"||!["",WEBHOOK_URL,oldWebhook].includes(url))return json(409,"existing_webhook_unverified");
  const set=await telegramCall(cfg.credentials,"setWebhook",{url:WEBHOOK_URL,secret_token:secret,allowed_updates:["message"],max_connections:2,drop_pending_updates:false},fetcher);
  if(set.state!=="accepted"||set.result!==true)return json(502,"webhook_not_confirmed");
  const checked=await telegramCall(cfg.credentials,"getWebhookInfo",{},fetcher);
  if(checked.state!=="accepted"||(checked.result as {url?:unknown}|null)?.url!==WEBHOOK_URL)return json(502,"webhook_not_confirmed");
  const scope={type:"chat",chat_id:cfg.credentials.chatId};
  const menu=await telegramCall(cfg.credentials,"setMyCommands",{commands:COMMANDS,scope},fetcher);
  if(menu.state!=="accepted"||menu.result!==true)return json(502,"webhook_ready_menu_not_confirmed");
  const listed=await telegramCall(cfg.credentials,"getMyCommands",{scope},fetcher);
  if(listed.state!=="accepted"||!Array.isArray(listed.result)||listed.result.length!==COMMANDS.length||
     !COMMANDS.every(c=>(listed.result as {command?:unknown}[]).some(x=>x.command===c.command)))return json(502,"webhook_ready_menu_not_confirmed");
  return json(200,"webhook_and_private_menu_verified");
}
