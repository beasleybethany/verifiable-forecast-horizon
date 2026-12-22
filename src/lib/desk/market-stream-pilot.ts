// Separate read-only pilot. Never used by the paper entry or settlement engine.
import { ASSETS } from "./assets";
import { normalize, type FeedSource, type Tick } from "./normalizeFeed";
import { hasAgreedPrices, isFreshExchangeEvent } from "./feed-health";
import { isCurrentMarket } from "./market-identity";
import { VALID_EXCHANGE_EVENT_IDLE_MS } from "./resilient-socket";

export const PILOT_MS = 300_000;
export const VALID_EVENT_SILENCE_MS = VALID_EXCHANGE_EVENT_IDLE_MS;
export const QUOTE_CACHE_MS = 1_000;
export const MIN_PROVIDER_COOLDOWN_MS = 30_000;
const MAX_QUOTE_READS = 120;
const MAX_TICKS_PER_KEY = 256;
const CRYPTO = ASSETS.filter(a => a.kind === "crypto");
const SERIES = new Set(CRYPTO.map(a => a.series));
const VENUES = ["coinbase", "kraken", "bitstamp"] as const;

export interface PilotSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close" | "error", listener: () => void): void;
}
type OpenSocket = (url: string) => Promise<PilotSocket>;
type Clock = () => number;
type QuoteResult = { status: number; receivedAt: number | null; retryAfterMs: number; body: { markets: unknown[] } | null };

export const FEED_CONFIG = {
  coinbase: { url: "https://ws-feed.exchange.coinbase.com", symbols: Object.fromEntries(CRYPTO.map(a => [a.coinbase!,a.id])),
    subscriptions: [{type:"subscribe",product_ids:CRYPTO.map(a=>a.coinbase),channels:["matches","heartbeat"]}] },
  kraken: { url: "https://ws.kraken.com/v2", symbols: Object.fromEntries(CRYPTO.map(a => [a.kraken!,a.id])),
    subscriptions: [{method:"subscribe",params:{channel:"trade",symbol:CRYPTO.map(a=>a.kraken),snapshot:false}}] },
  bitstamp: { url: "https://ws.bitstamp.net", symbols: Object.fromEntries(CRYPTO.map(a => [a.bitstamp!,a.id])),
    subscriptions: CRYPTO.map(a=>({event:"bts:subscribe",data:{channel:"live_trades_"+a.bitstamp}})) },
} as const;

type Observation = { source: FeedSource; price: number; eventAt: number; receivedAt: number; latencyMs: number; id: string };
export class SpotObservationStore {
  private rows = new Map<string, Observation>();
  private seen = new Map<string, Set<string>>();
  accepted = 0;
  rejected = 0;
  accept(tick: Tick, now: number): boolean {
    const key = tick.symbol+":"+tick.source;
    const prior = this.rows.get(key);
    const ids = this.seen.get(key) ?? new Set<string>();
    if (!CRYPTO.some(a=>a.id===tick.symbol) || !VENUES.includes(tick.source) || !tick.id || tick.id==="undefined" ||
        !Number.isFinite(tick.price) || tick.price<=0 || !Number.isFinite(tick.qty) || tick.qty<0 ||
        !isFreshExchangeEvent({ageMs:0,latencyMs:now-tick.eventAt}) ||
        (prior && tick.eventAt<prior.eventAt) || ids.has(tick.id)) {
      this.rejected++; return false;
    }
    ids.add(tick.id);
    if(ids.size>MAX_TICKS_PER_KEY) ids.delete(ids.values().next().value!);
    this.seen.set(key,ids);
    this.rows.set(key,{source:tick.source,price:tick.price,eventAt:tick.eventAt,receivedAt:now,latencyMs:now-tick.eventAt,id:tick.id});
    this.accepted++;return true;
  }
  disconnect(source: FeedSource) {
    // Never allow previously observed events to masquerade as current after a disconnect.
    for (const key of this.rows.keys()) if(key.endsWith(":"+source)) this.rows.delete(key);
  }
  snapshot(now: number) {
    return CRYPTO.map(a=>{
      const sources=VENUES.map(source=>{
        const value=this.rows.get(a.id+":"+source);
        return value && isFreshExchangeEvent({ageMs:now-value.receivedAt,latencyMs:value.latencyMs})?
          {...value,live:true,ageMs:now-value.eventAt} : {source,live:false,ageMs:value?now-value.eventAt:null};
      });
      const prices=sources.flatMap(v=>v.live&&"price" in v?[v.price]:[]).sort((a,b)=>a-b);
      const mid=prices.length?prices.length%2?prices[Math.floor(prices.length/2)]!:(prices[prices.length/2-1]!+prices[prices.length/2]!)/2:null;
      const spreadPct=mid&&prices.length>=2?(prices.at(-1)!-prices[0]!)/mid*100:null;
      const healthy=sources.every(v=>v.source==="bitstamp"||v.live)&&hasAgreedPrices(spreadPct);
      return {asset:a.id,requiredFeedsHealthy:healthy,liveVenueCount:prices.length,spreadPct,
        compositePrice:healthy?mid:null,sources};
    });
  }
}

type Connection = { socket: PilotSocket|null; connecting: boolean; retryAt:number; lastValidAt:number; attempt:number; generation:number; reconnects:number };
export class PublicSpotPilot {
  readonly evidence = new SpotObservationStore();
  private states = Object.fromEntries(VENUES.map(source=>[source,{socket:null,connecting:false,retryAt:0,lastValidAt:0,attempt:0,generation:0,reconnects:0}])) as Record<FeedSource,Connection>;
  private until = 0;
  private interval: ReturnType<typeof setInterval>|null=null;
  constructor(private readonly open:OpenSocket, private readonly clock:Clock=Date.now,private readonly random= Math.random) {}
  get active() { return this.until>this.clock(); }
  get expiresAt(){ return this.until||null; }
  start() {
    if(this.active)return false;
    this.stop();
    this.until=this.clock()+PILOT_MS;
    // One connection attempt per venue, and one shared watchdog.
    for(const source of VENUES)void this.connect(source);
    this.interval=setInterval(()=>this.tick(),1000);
    return true;
  }
  stop() {
    this.until=0;
    if(this.interval!==null)clearInterval(this.interval);
    this.interval=null;
    for(const source of VENUES){
      const state=this.states[source];state.generation++;state.connecting=false;
      const prior=state.socket;state.socket=null;
      try{prior?.close(1000,"pilot stopped");}catch{/* already closed */}
      this.evidence.disconnect(source);
    }
  }
  tick() {
    if(!this.active){this.stop();return;}
    const now=this.clock();
    for(const source of VENUES){
      const state=this.states[source];
      if((state.socket||state.connecting)&& now-state.lastValidAt>=VALID_EVENT_SILENCE_MS)this.fail(source,state.generation);
      if(!state.socket&&!state.connecting&&now>=state.retryAt)void this.connect(source);
    }
  }
  private fail(source:FeedSource,generation:number){
    const state=this.states[source];
    if(state.generation!==generation||(!state.socket&&!state.connecting))return;
    const prior=state.socket;state.socket=null;state.connecting=false;state.generation++;state.reconnects++;
    try{prior?.close(1000,"feed interrupted");}catch{/* already closed */}
    this.evidence.disconnect(source);
    const cap=Math.min(30_000,1000*2**Math.min(state.attempt++,5));
    state.retryAt=this.clock()+Math.min(30_000,Math.round(cap*(0.8+0.4*this.random())));
  }
  private async connect(source:FeedSource){
    const state=this.states[source];
    if(!this.active||state.socket||state.connecting)return;
    state.connecting=true;state.lastValidAt=this.clock();
    const generation=++state.generation;
    try{
      const socket=await this.open(FEED_CONFIG[source].url);
      if(!this.active||state.generation!==generation){try{socket.close(1000,"pilot expired");}catch{/* closed */}return;}
      state.socket=socket;state.connecting=false;
      socket.addEventListener("close",()=>this.fail(source,generation));
      socket.addEventListener("error",()=>this.fail(source,generation));
      socket.addEventListener("message",event=>{
        if(!this.active||state.generation!==generation||state.socket!==socket)return;
        if(typeof event.data!=="string"||event.data.length>262_144)return;
        try{
          const now=this.clock();
          const value=JSON.parse(event.data) as Record<string,unknown>;
          const ticks=normalize(source,value,FEED_CONFIG[source].symbols);
          let accepted=false;
          for(const tick of ticks)if(this.evidence.accept(tick,now))accepted=true;
          if(accepted){state.lastValidAt=now;state.attempt=0;}
        }catch{/* malformed frames cannot refresh evidence */}
      });
      for(const subscription of FEED_CONFIG[source].subscriptions)socket.send(JSON.stringify(subscription));
    }catch{this.fail(source,generation);}
  }
  snapshot(){
    const now=this.clock();
    if(!this.active)this.stop();
    return {pilotOnly:true,active:this.active,expiresAt:this.expiresAt,observedAt:now,
      acceptedEvents:this.evidence.accepted,rejectedEvents:this.evidence.rejected,
      venues:VENUES.map(source=>({source,connected:this.states[source].socket!==null,reconnects:this.states[source].reconnects})),
      assets:this.evidence.snapshot(now)};
  }
}

/** Single-runtime coordinator; a single named Durable Object provides the shared scope. */
export class PublicKalshiPilot {
  private inflight = new Map<string,Promise<QuoteResult>>();
  private cache = new Map<string,{result:QuoteResult; expiresAt:number}>();
  private coolingUntil=0;
  private lastStarted=-Infinity;
  private requestCount=0;
  constructor(private readonly fetcher:typeof fetch=fetch,private readonly clock:Clock=Date.now) {}
  status(){return {upstreamRequests:this.requestCount,cooldownMs:Math.max(0,this.coolingUntil-this.clock())};}
  private unavailable(status:number,retryAfterMs=0):QuoteResult {
    return {status,receivedAt:null,retryAfterMs,body:null};
  }
  read(series:string):Promise<QuoteResult>{
    const now=this.clock();
    if(!SERIES.has(series))return Promise.resolve(this.unavailable(400));
    if(now<this.coolingUntil)return Promise.resolve(this.unavailable(429,this.coolingUntil-now));
    const pending=this.inflight.get(series);if(pending)return pending;
    const saved=this.cache.get(series);
    if(saved&&saved.result.receivedAt!==null&&now>=saved.result.receivedAt&&now<saved.expiresAt)return Promise.resolve(saved.result);
    if(this.requestCount>=MAX_QUOTE_READS)return Promise.resolve(this.unavailable(503));
    // No bursts or parallel distinct paths during the bounded pilot.
    if(this.inflight.size||now-this.lastStarted<1_000)return Promise.resolve(this.unavailable(503,Math.max(250,1000-(now-this.lastStarted))));
    this.lastStarted=now;this.requestCount++;
    const promise=this.fetchSeries(series).finally(()=>{if(this.inflight.get(series)===promise)this.inflight.delete(series);});
    this.inflight.set(series,promise);
    return promise;
  }
  private async fetchSeries(series:string):Promise<QuoteResult>{
    try{
      const target=new URL("https://external-api.kalshi.com/trade-api/v2/markets");
      target.search=new URLSearchParams({series_ticker:series,status:"open",limit:"5"}).toString();
      const response=await this.fetcher(target,{method:"GET",redirect:"error",signal:AbortSignal.timeout(4_000),headers:{Accept:"application/json"}});
      if(response.status===429){
        const header=response.headers.get("Retry-After");
        const seconds=header!==null&&/^\d+(\.\d+)?$/.test(header)?Number(header)*1000:NaN;
        const date=header!==null?Date.parse(header)-this.clock():NaN;
        const delay=Math.max(MIN_PROVIDER_COOLDOWN_MS,Number.isFinite(seconds)?seconds:Number.isFinite(date)?date:0);
        this.coolingUntil=this.clock()+delay;this.cache.clear();
        return this.unavailable(429,delay);
      }
      if(!response.ok){this.coolingUntil=this.clock()+MIN_PROVIDER_COOLDOWN_MS;this.cache.clear();return this.unavailable(502,MIN_PROVIDER_COOLDOWN_MS);}
      const receivedAt=this.clock();
      const raw=await response.json() as {markets?:unknown[]};
      if(!Array.isArray(raw.markets))return this.unavailable(502);
      // Bound the response to the requested configured market identity.
      const markets=raw.markets.filter(v=>isCurrentMarket(v,series,receivedAt));
      if(markets.length!==1)return this.unavailable(404);
      const result:QuoteResult={status:200,receivedAt,retryAfterMs:0,body:{markets}};
      let expiresAt=receivedAt+QUOTE_CACHE_MS;
      for(const market of markets){
        const open=Date.parse(market.open_time),close=Date.parse(market.close_time);
        if(!Number.isFinite(open)||!Number.isFinite(close)||receivedAt<open||receivedAt>=close){expiresAt=receivedAt;break;}
        expiresAt=Math.min(expiresAt,close,open+(Math.floor((receivedAt-open)/60_000)+1)*60_000);
      }
      if(expiresAt>this.clock())this.cache.set(series,{result,expiresAt});
      return result;
    }catch{this.coolingUntil=this.clock()+MIN_PROVIDER_COOLDOWN_MS;this.cache.clear();return this.unavailable(502,MIN_PROVIDER_COOLDOWN_MS);}
  }
}
