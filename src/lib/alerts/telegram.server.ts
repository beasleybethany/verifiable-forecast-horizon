// No client imports. Only credentials from the server environment.
import { disableNotification, safeDeliveryError, validEvent, type AlertEvent, type DeliveryOutcome, type DeliveryError } from "./telegram-policy";
import type { Admin } from "@/lib/desk/server/admin";

export function telegramConfiguration(env: NodeJS.ProcessEnv = process.env) {
  const token = env["TELEGRAM_BOT_TOKEN"]?.trim() ?? "";
  const chatId = env["TELEGRAM_CHAT_ID"]?.trim() ?? "";
  // Personal chat only. Never accept destination, bot token or message text from an HTTP client.
  const credentials = /^\d+:[A-Za-z0-9_-]{20,}$/.test(token) && /^[1-9]\d{0,19}$/.test(chatId) ? {token,chatId} : null;
  return {credentials,automatic:env["TELEGRAM_ALERTS_ENABLED"]==="on",
    quiet:env["TELEGRAM_QUIET_HOURS"]!=="off",criticalOverride:env["TELEGRAM_CRITICAL_DURING_QUIET_HOURS"]==="on"};
}

export type AlertLedger = {
  reserve(event: AlertEvent): Promise<"reserved"|"duplicate"|"unavailable">;
  finish(eventId: string, status: "sent"|"failed"|"unknown", error: DeliveryError|null, sentAt: string|null): Promise<boolean>;
};
export function databaseAlertLedger(admin: Admin): AlertLedger {
  return {
    async reserve(event) {
      try {
        const {error} = await admin.from("horizon_alert_events").insert({event_id:event.eventId,kind:event.kind,status:"reserved"}).abortSignal(AbortSignal.timeout(2000));
        return error ? error.code==="23505"?"duplicate":"unavailable" : "reserved";
      } catch { return "unavailable"; }
    },
    async finish(eventId,status,error,sentAt) {
      try {
        const {data,error:dbError} = await admin.from("horizon_alert_events").update({status,error_code:error,sent_at:sentAt,updated_at:new Date().toISOString()})
          .eq("event_id",eventId).eq("status","reserved").select("event_id").abortSignal(AbortSignal.timeout(2000)).maybeSingle();
        return !dbError && !!data;
      } catch { return false; }
    },
  };
}
/** At most one outbound attempt per event ID, including uncertain network results.
 * A crash after reservation cannot cause a duplicate; a crash before send can leave an undelivered reservation.
 */
export async function dispatchTelegram(event: AlertEvent, ledger: AlertLedger, options: {
  now?: number; env?: NodeJS.ProcessEnv; fetcher?: typeof fetch;
} = {}): Promise<DeliveryOutcome> {
  if (!validEvent(event)) return "delivery_unknown";
  const config=telegramConfiguration(options.env);
  if (!config.credentials) return "not_configured";
  if (event.kind!=="test"&&event.kind!=="command"&&!config.automatic) return "disabled";
  const claim=await ledger.reserve(event);
  if(claim==="duplicate")return "duplicate";
  if(claim!=="reserved")return "ledger_unavailable";
  const now=options.now??Date.now();
  let outcome: "sent"|"provider_rejected"|"delivery_unknown"="delivery_unknown";
  try {
    const {token,chatId}=config.credentials;
    const response=await (options.fetcher??fetch)(`https://api.telegram.org/bot${token}/sendMessage`,{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:chatId,text:event.text,disable_notification:disableNotification(event.kind,now,config.quiet,config.criticalOverride),disable_web_page_preview:true}),
      redirect:"error",signal:AbortSignal.timeout(3500),
    });
    const payload=await response.json() as {ok?:boolean;result?:{message_id?:number}};
    if(response.ok&&payload.ok===true&&Number.isSafeInteger(payload.result?.message_id))outcome="sent";
    else if(payload.ok===false)outcome="provider_rejected";
  } catch { /* No URL, token, chat ID, raw response or provider error is logged. */ }
  const saved=await ledger.finish(event.eventId,outcome==="sent"?"sent":outcome==="provider_rejected"?"failed":"unknown",outcome==="sent"?null:outcome,outcome==="sent"?new Date().toISOString():null);
  return saved ? outcome : "delivery_unknown";
}

export type SafeStatus = { configured:boolean; automatic:boolean; ledgerReady:boolean; lastSentAt:string|null; lastError:DeliveryError|null; quietHours:boolean; criticalOverride:boolean };
export async function readTelegramStatus(admin?: Admin, env: NodeJS.ProcessEnv = process.env): Promise<SafeStatus> {
  const cfg=telegramConfiguration(env);
  const base={configured:!!cfg.credentials,automatic:cfg.automatic,ledgerReady:false,lastSentAt:null,lastError:null,quietHours:cfg.quiet,criticalOverride:cfg.criticalOverride};
  if(!admin)return base;
  try {
    const [latest,sent]=await Promise.all([
      admin.from("horizon_alert_events").select("status,error_code").order("created_at",{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(2000)).maybeSingle(),
      admin.from("horizon_alert_events").select("sent_at").eq("status","sent").order("sent_at",{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(2000)).maybeSingle(),
    ]);
    if(latest.error||sent.error)return {...base,lastError:"ledger_unavailable"};
    const error=latest.data?.status==="reserved"||latest.data?.status==="unknown"?"delivery_unknown":safeDeliveryError(latest.data?.error_code);
    const at=sent.data?.sent_at;
    return {...base,ledgerReady:true,lastSentAt:at&&Number.isFinite(Date.parse(at))?new Date(at).toISOString():null,lastError:error};
  }catch{return {...base,lastError:"ledger_unavailable"};}
}
