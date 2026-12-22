import {timingSafeEqual} from "node:crypto";
import {ASSETS} from "@/lib/desk/assets";
const assets=new Set<string>(ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id));
export type OwnerCommand = {updateId:number;command:"status"|"signal"|"misses"|"results"|"quiet"|"test"|"help";asset?:string};
const validSecret=(value:string|undefined):value is string=>typeof value==="string"&&/^[A-Za-z0-9_-]{32,256}$/.test(value);
export function authenticWebhook(header:string|null,secret:string|undefined,enabled:boolean){
  if(!enabled||!validSecret(secret)||!validSecret(header??undefined))return false;
  const a=Buffer.from(header!),b=Buffer.from(secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}
const record=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
/** Reject unauthenticated/group/channel/forwarded sender and arbitrary arguments. */
export function parseOwnerCommand(update:unknown,ownerChatId:string|undefined):OwnerCommand|null{
  if(!ownerChatId||!/^[1-9]\d{0,19}$/.test(ownerChatId))return null;
  const u=record(update),m=record(u["message"]),chat=record(m["chat"]),from=record(m["from"]);
  if(!Number.isSafeInteger(u["update_id"])||Number(u["update_id"])<0||chat["type"]!=="private"||
    !Number.isSafeInteger(chat["id"])||!Number.isSafeInteger(from["id"])||String(chat["id"])!==ownerChatId||
    String(from["id"])!==ownerChatId||from["is_bot"]===true||typeof m["text"]!=="string"||m["text"].length>120)return null;
  const match=m["text"].trim().match(/^\/(status|signal|misses|results|quiet|test|start|help)(?:@HorizonObservatoryAlertsBot)?(?:\s+([A-Za-z0-9]+))?$/i);
  if(!match)return null;
  const command=match[1]!.toLowerCase(),arg=match[2]?.toUpperCase();
  if(command==="signal"){
    const asset=arg??"ETH";
    if(!assets.has(asset))return {updateId:Number(u["update_id"]),command:"help"};
    return {updateId:Number(u["update_id"]),command:"signal",asset};
  }
  if(arg)return {updateId:Number(u["update_id"]),command:"help"};
  return {updateId:Number(u["update_id"]),command:command==="start"?"help":command as OwnerCommand["command"]};
}
