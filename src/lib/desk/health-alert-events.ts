const ASSETS = ["BTC", "ETH", "SOL", "XRP", "DOGE"];
const MARKS = [3, 6, 9, 12];
const WINDOW = 900_000;
export type MissRow = {kind:string; minute:number; asset:string; missed:boolean; scheduled_at:string};
export type PendingSettlement = {ticker:string;asset:string;window_end:string;official_result:string|null;rules_sha256:string|null};
export type Receipt = {ticker:string; received_at:string; result:string|null; rules_sha256:string|null; response:unknown};
export type HealthEvent =
  | {id:string; kind:"checkpoint_misses"; mark:number; firstAt:number; secondAt:number}
  | {id:string; kind:"official_settlement_received_late"; ticker:string; closeAt:number; receivedAt:number}
  | {id:string; kind:"settlement_ledger_pending"; ticker:string; closeAt:number};

const fields = (v:unknown): Record<string,unknown> => v && typeof v==="object" && !Array.isArray(v) ? v as Record<string,unknown> : {};
const stamp = (v:unknown) => typeof v==="string" ? Date.parse(v) : NaN;

export function checkpointMissEvents(rows:readonly MissRow[], now:number):HealthEvent[] {
  const out:HealthEvent[]=[];
  for(const mark of MARKS){
    const groups=new Map<number,Map<string,boolean>>();
    for(const r of rows){
      if(r.kind!=="prediction" || r.minute!==mark || !ASSETS.includes(r.asset)) continue;
      const at=stamp(r.scheduled_at);
      if(!Number.isFinite(at) || at>now || at%WINDOW!==mark*60_000) continue;
      const group=groups.get(at)??new Map<string,boolean>();
      // A conflicting recorded success defeats an all-missed claim.
      group.set(r.asset,(group.get(r.asset)??true) && r.missed===true);
      groups.set(at,group);
    }
    const latest=Math.floor((now-mark*60_000-10_000)/WINDOW)*WINDOW+mark*60_000;
    const full=(at:number)=>ASSETS.every(a=>groups.get(at)?.get(a)===true);
    if(!full(latest)||!full(latest-WINDOW)) continue;
    let first=latest-WINDOW;
    while(full(first-WINDOW)) first-=WINDOW;
    // An incomplete previous cohort is unknown, never itself counted as a miss.
    out.push({id:`all-missed:${mark}:${first}`,kind:"checkpoint_misses",mark,firstAt:first,secondAt:first+WINDOW});
  }
  return out;
}

export function lateSettlementEvents(rows:readonly Receipt[],now:number):HealthEvent[]{
  const receipts=new Map<string,{closeAt:number;receivedAt:number}>();
  for(const r of rows){
    const m=fields(r.response), receivedAt=stamp(r.received_at), closeAt=stamp(m["close_time"]);
    if(!r.ticker || !r.rules_sha256 || m["ticker"]!==r.ticker || m["status"]!=="finalized" ||
      m["market_type"]!=="binary" || (m["result"]!=="yes" && m["result"]!=="no") ||
      r.result!==m["result"].toUpperCase() || !Number.isFinite(closeAt) ||
      !Number.isFinite(receivedAt) || receivedAt<closeAt || receivedAt>now) continue;
    if(receivedAt<(receipts.get(r.ticker)?.receivedAt??Infinity)) receipts.set(r.ticker,{closeAt,receivedAt});
  }
  return [...receipts].filter(([,v])=>now-v.receivedAt<=15*60_000 && v.receivedAt-v.closeAt>120_000)
    .map<HealthEvent>(([ticker,v])=>({id:`official-settlement-receipt:${ticker}`,kind:"official_settlement_received_late",ticker,...v}));
}

/** A pending ledger record is not proof Kalshi has failed to settle. */
export function pendingSettlementEvents(rows:readonly PendingSettlement[],now:number):HealthEvent[]{
  const found=new Map<string,number>();
  for(const r of rows){
    const close=stamp(r.window_end);
    if(r.official_result!=="PENDING"||!ASSETS.includes(r.asset)||!r.rules_sha256||!Number.isFinite(close)||
      close%WINDOW!==0||now-close<=120_000||now-close>WINDOW||!/^KX(BTC|ETH|SOL|XRP|DOGE)15M-[A-Z0-9-]+$/.test(r.ticker))continue;
    found.set(r.ticker,close);
  }
  return [...found].map(([ticker,closeAt])=>({id:`settlement-ledger-pending:${ticker}`,kind:"settlement_ledger_pending",ticker,closeAt}));
}
