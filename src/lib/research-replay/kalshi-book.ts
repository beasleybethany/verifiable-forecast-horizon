// Offline stream reducer. No SDK, credentials, provider requests, or order capabilities.
export type WindowDefinition = {ticker:string; opensAt:number; closesAt:number};
type LevelMap = Map<number,number>;
type Book = {yes:LevelMap;no:LevelMap;receivedAt:number;sentAt:number|null};
const pxUnits=10_000, maximumLevels=10_001;
const object=(value:unknown): Record<string,unknown>|null =>
  value!==null&&typeof value==="object"&&!Array.isArray(value) ? value as Record<string,unknown> : null;
function fixed(value:unknown,dp:2|4,signed=false):number|null {
  if(typeof value!=="string" || value.length>22 ||
    !(dp===4 ? /^\d+\.\d{4}$/ : signed ? /^-?\d+\.\d{2}$/ : /^\d+\.\d{2}$/).test(value)) return null;
  const n=Number(value.replace(".",""));
  return Number.isSafeInteger(n) ? n : null;
}
function levels(value:unknown):LevelMap|null {
  if(value===undefined)return new Map(); // Optional order-book side on snapshots.
  if(!Array.isArray(value)||value.length>maximumLevels)return null;
  const out:LevelMap=new Map();
  for(const row of value){
    if(!Array.isArray(row)||row.length!==2)return null;
    const p=fixed(row[0],4),q=fixed(row[1],2);
    if(p===null||p<0||p>pxUnits||q===null||q<=0||out.has(p))return null;
    out.set(p,q);
  }
  return out;
}
function bestBid(side:LevelMap):number|null {
  let best:number|null=null;
  for(const p of side.keys())if(best===null||p>best)best=p;
  return best;
}

export class ReplayBookSession {
  private lastSeq:number|null=null;
  private lastReceivedAt:number|null=null;
  private broken=false;
  private books=new Map<string,Book>();
  private windows=new Map<string,WindowDefinition>();

  /** Instantiate a new object for every socket epoch; do not reapply a prior socket's frames. */
  constructor(private readonly sid:number, windows:readonly WindowDefinition[]){
    if(!Number.isSafeInteger(sid)||sid<0||!windows.length||windows.length>24)throw new Error("Invalid replay subscription");
    for(const w of windows){
      if(!/^[A-Z0-9-]{1,100}$/.test(w.ticker)||!Number.isSafeInteger(w.opensAt)||!Number.isSafeInteger(w.closesAt)||
        w.opensAt<0||w.closesAt-w.opensAt!==900_000||this.windows.has(w.ticker))throw new Error("Invalid replay contract window");
      this.windows.set(w.ticker,{...w});
    }
  }

  private fail() {
    this.broken=true;
    this.books.clear();
    return "reconnect-and-resnapshot" as const;
  }

  apply(frame:unknown, receivedAt:number) {
    if(this.broken)return "reconnect-and-resnapshot" as const;
    const f=object(frame);
    if(!f||(f["type"]!=="orderbook_snapshot"&&f["type"]!=="orderbook_delta")||f["sid"]!==this.sid)return "ignored" as const;
    const seq=f["seq"];
    if(typeof seq!=="number"||!Number.isSafeInteger(seq)||seq<1||
      !Number.isSafeInteger(receivedAt)||receivedAt<0||
      (this.lastReceivedAt!==null&&receivedAt<this.lastReceivedAt))return this.fail();
    if(this.lastSeq===seq)return "ignored" as const;
    if(this.lastSeq!==null&&seq!==this.lastSeq+1)return this.fail();
    // No dependence on exchange clocks, which can repeat or move backwards in conflated updates.
    this.lastSeq=seq;
    this.lastReceivedAt=receivedAt;
    const m=object(f["msg"]);
    if(!m||typeof m["market_ticker"]!=="string")return this.fail();
    const ticker=m["market_ticker"];
    if(!this.windows.has(ticker))return "ignored" as const;
    const sent=f["sending_ts_ms"];
    if(sent!==undefined&&(typeof sent!=="number"||!Number.isSafeInteger(sent)||sent<0||sent>receivedAt))return this.fail();
    const sentAt=typeof sent==="number"?sent:null;
    if(f["type"]==="orderbook_snapshot"){
      const yes=levels(m["yes_dollars_fp"]),no=levels(m["no_dollars_fp"]);
      if(!yes||!no)return this.fail();
      this.books.set(ticker,{yes,no,receivedAt,sentAt});
      return "applied" as const;
    }
    const b=this.books.get(ticker);
    const side=m["side"], price=fixed(m["price_dollars"],4),delta=fixed(m["delta_fp"],2,true);
    if(!b || (side!=="yes"&&side!=="no")||price===null||price<0||price>pxUnits||delta===null)return this.fail();
    const shelf=b[side], updated=(shelf.get(price)??0)+delta;
    if(!Number.isSafeInteger(updated)||updated<0)return this.fail();
    if(updated===0)shelf.delete(price);else shelf.set(price,updated);
    b.receivedAt=receivedAt;b.sentAt=sentAt;
    return "applied" as const;
  }

  quote(ticker:string,now:number,maxAgeMs=4_000){
    if(this.broken)return {status:"resync-required"} as const;
    const w=this.windows.get(ticker);
    if(!w||!Number.isSafeInteger(now)||now<w.opensAt||now>=w.closesAt)return {status:"outside-window"} as const;
    const b=this.books.get(ticker);
    if(!b)return {status:"awaiting-snapshot"} as const;
    if(b.sentAt===null)return {status:"unknown-source-time"} as const;
    if(!Number.isSafeInteger(maxAgeMs)||maxAgeMs<=0||b.sentAt<w.opensAt||b.receivedAt>now||now-b.sentAt>maxAgeMs)return {status:"stale"} as const;
    const y=bestBid(b.yes),n=bestBid(b.no);
    if(y===null||n===null)return {status:"one-sided-or-empty"} as const;
    if(y+n>=pxUnits||y===0||n===0)return {status:"locked-crossed-or-extreme"} as const;
    return {status:"research-quote", yesBid4:y,noBid4:n,yesAsk4:pxUnits-n,noAsk4:pxUnits-y,
      sourceSentAt:b.sentAt,receivedAt:b.receivedAt} as const;
  }
}
