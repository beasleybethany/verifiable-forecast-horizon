import { isDeferredCoinbaseSkip } from "./ingestion-pool";
import { ProviderHttpError } from "./history-cooldown";
import { MINUTE_MS } from "./history-recovery";

export type RequestOutcome = { provider:"coinbase"|"kalshi"; asset:string; status:"succeeded"|"deferred"|"failed"; rows:number; httpStatus?:number; retryAfter?:string|null; responseHeaders?:Record<string,string> };
export function requestOutcome(job:{kind:"cb"|"kw";asset:string}, result:PromiseSettledResult<number>, deferCoinbase?:string):RequestOutcome {
  const common={provider:job.kind==="cb"?"coinbase" as const:"kalshi" as const,asset:job.asset};
  if(result.status==="fulfilled") return Number.isSafeInteger(result.value)&&result.value>=0 ? {...common,status:"succeeded",rows:result.value} : {...common,status:"failed",rows:0};
  const message=result.reason instanceof Error?result.reason.message:"";
  if(isDeferredCoinbaseSkip(job.kind,message,deferCoinbase))return {...common,status:"deferred",rows:0};
  const match=/\bHTTP ([1-5][0-9]{2})\b/.exec(message);
  return {...common,status:"failed",rows:0,...(match?{httpStatus:Number(match[1])}:{}),...(result.reason instanceof ProviderHttpError && result.reason.status===429 ? {retryAfter:result.reason.retryAfter,responseHeaders:result.reason.responseHeaders}: {})};
}
export const INGEST_FRESH_MS=120_000;
export function ingestionHealth(assets:readonly string[], requests:readonly RequestOutcome[], stored:unknown, now:number) {
  const bounds=stored&&typeof stored==="object"?stored as Record<string,{max?:unknown}|undefined>:null;
  const data=assets.map(asset=>{
    const value=bounds?.[asset]?.max;
    const latest=typeof value==="string"?Date.parse(value):NaN;
    const age=now-latest;
    const closedMinute = Number.isFinite(now) && latest % MINUTE_MS === 0 && age >= MINUTE_MS;
    const status = Number.isFinite(age) && age > INGEST_FRESH_MS ? "stale" as const : closedMinute ? "fresh" as const : "unavailable" as const;
    return {asset,status,latest:status==="unavailable"?null:new Date(latest).toISOString(),ageMs:status==="unavailable"?null:age};
  });
  const freshness=!data.length||data.some(x=>x.status==="unavailable")?"unavailable":data.some(x=>x.status==="stale")?"stale":"fresh";
  const succeeded=requests.filter(x=>x.status==="succeeded").length;
  const deferred=requests.filter(x=>x.status==="deferred").length;
  const failed=requests.filter(x=>x.status==="failed").length;
  const candlesFetched=requests.filter(x=>x.provider==="coinbase"&&x.status==="succeeded").reduce((n,x)=>n+x.rows,0);
  const status=failed?"failed":deferred?"deferred":freshness!=="fresh"?"stale_data":candlesFetched===0?"no_new_candles":"healthy";
  return {healthy:status==="healthy",status,freshness,candlesFetched,succeeded,deferred,failed,requests,data};
}
