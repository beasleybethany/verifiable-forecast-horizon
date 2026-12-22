import {ASSETS} from "./assets";
import {MARKS} from "./forecast";
import {PAPER_ENTRY_MINUTE} from "./paper-schedule";
import {iso,type Admin} from "./server/admin";

type Receipt={asset:string;kind:string;minute:number};
/** Only the ordinary fallback can skip duplicate quote reads.
 * Require a complete durable grid through the current mark. Missed records
 * are immutable evidence, not permission to manufacture a replacement.
 * The precise request and minute-11 forecast/benchmark remain independent.
 */
export function hasCompletePaperReceipts(now:number,rows:readonly Receipt[]):boolean {
  const minute=new Date(now).getUTCMinutes()%15;
  if(!MARKS.some(m=>m===minute))return false;
  const assets=ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id);
  const expected=new Set(assets.flatMap(a=>[
    ...MARKS.filter(m=>m<=minute).map(m=>`${a}:prediction:${m}`),
    ...(minute>PAPER_ENTRY_MINUTE?[`${a}:paper:${PAPER_ENTRY_MINUTE}`]:[]),
  ]));
  const seen=new Set<string>();
  for(const r of rows){
    const key=`${r.asset}:${r.kind}:${r.minute}`;
    if(!expected.has(key))continue;
    if(seen.has(key))return false;
    seen.add(key);
  }
  return expected.size>0&&seen.size===expected.size;
}
export async function ordinaryPaperAlreadyRecorded(admin:Admin,now:number):Promise<boolean>{
  const minute=new Date(now).getUTCMinutes()%15;
  if(!MARKS.some(m=>m===minute))return false;
  const windowStart=Math.floor(now/900000)*900000;
  try{
    const {data,error}=await admin.from("records").select("asset,kind,minute")
      .eq("window_start",iso(windowStart)).eq("window_end",iso(windowStart+900000))
      .in("asset",ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id))
      .in("kind",["paper","prediction"]).limit(100).abortSignal(AbortSignal.timeout(1000));
    return !error&&!!data&&hasCompletePaperReceipts(now,data);
  }catch{return false;} // original fallback behavior when ledger evidence is unavailable
}
