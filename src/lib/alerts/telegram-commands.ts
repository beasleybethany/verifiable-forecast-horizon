/** Pure, allowlisted private command grammar. No raw user text is retained. */
export const COMMANDS = [
  { command: "help", description: "Show read-only commands" },
  { command: "status", description: "Worker and alert status" },
  { command: "signal", description: "Recorded forecast: /signal BTC" },
  { command: "results", description: "Recent officially scored research" },
  { command: "misses", description: "Last-hour checkpoint coverage" },
  { command: "quiet", description: "Quiet-hours settings" },
  { command: "test", description: "Request an audible test" },
] as const;
export type CommandName = typeof COMMANDS[number]["command"];
export type CoreAsset = "BTC"|"ETH"|"SOL"|"XRP"|"DOGE";
const CORE = new Set<CoreAsset>(["BTC","ETH","SOL","XRP","DOGE"]);
export type Command = { name: CommandName; asset?: CoreAsset };
const obj=(v:unknown):Record<string,unknown>|null => v!=null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;

export function parseOwnerUpdate(value:unknown,chatId:string,now:number): { id:number; command:Command }|null {
  const update=obj(value), message=obj(update?.["message"]), chat=obj(message?.["chat"]), from=obj(message?.["from"]);
  const id=update?.["update_id"], date=message?.["date"], text=message?.["text"];
  if(typeof id!=="number"||!Number.isSafeInteger(id)||id<0||
    !/^[1-9]\d{0,19}$/.test(chatId)||chat?.["type"]!=="private"||
    typeof chat?.["id"]!=="number"||!Number.isSafeInteger(chat["id"])||String(chat["id"])!==chatId||
    typeof from?.["id"]!=="number"||!Number.isSafeInteger(from["id"])||String(from["id"])!==chatId||
    from["is_bot"]!==false||typeof date!=="number"||!Number.isSafeInteger(date)||date*1000>now+30_000||now-date*1000>5*60_000||
    typeof text!=="string"||text.length>120) return null;
  const match=/^\/([a-z]+)(?:@([a-zA-Z0-9_]+))?(?:\s+([a-zA-Z]+))?\s*$/i.exec(text.trim());
  if(!match||match[2]&&match[2].toLowerCase()!=="horizonobservatoryalertsbot")return null;
  const alias=match[1]!.toLowerCase(), argument=match[3]?.toUpperCase();
  const asset=argument&&CORE.has(argument as CoreAsset)?argument as CoreAsset:undefined;
  if(alias==="start")return {id,command:{name:"help"}};
  if(alias==="health")return {id,command:{name:"status"}};
  if(CORE.has(alias.toUpperCase() as CoreAsset)&&!argument)return {id,command:{name:"signal",asset:alias.toUpperCase() as CoreAsset}};
  if(alias==="signal"&&(argument===undefined||asset))return {id,command:{name:"signal",asset:asset??"BTC"}};
  if(alias==="results"&&(argument===undefined||argument==="ALL"||asset))return {id,command:asset?{name:"results",asset}:{name:"results"}};
  if(!argument&&["help","status","misses","quiet","test"].includes(alias))return {id,command:{name:alias as CommandName}};
  return {id,command:{name:"help"}};
}

export const HELP_TEXT = "Horizon Observatory · private research\n/status — worker and alert health\n/signal BTC (or ETH, SOL, XRP, DOGE) — latest recorded forecast, not a live trade\n/results [coin] — recent officially scored guesses\n/misses — last-hour checkpoint coverage\n/quiet — quiet-hours status\n/test — audible test\n/help — this menu\nPaper research only. No orders, deposits, transfers or cash-outs.";
