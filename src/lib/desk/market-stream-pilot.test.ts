import {afterEach,describe,expect,it,vi} from "vitest";
import {PILOT_MS,PublicKalshiPilot,PublicSpotPilot,SpotObservationStore,type PilotSocket} from "./market-stream-pilot";
import type { Tick } from "./normalizeFeed";
import worker,{MarketStreamPilot} from "../../../ops/market-stream/worker";

afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
const BASE=1_800_000_000_000;
const tick=(source:Tick["source"],price:number,eventAt:number,id="1"):Tick=>({source,price,eventAt,id,symbol:"BTC",qty:1,side:"buy"});

describe("shared public spot evidence",()=>{
  it("requires both critical venues, preserves both timestamps and never substitutes Bitstamp",()=>{
    const s=new SpotObservationStore();
    expect(s.accept(tick("coinbase",100,BASE-50),BASE)).toBe(true);
    expect(s.accept(tick("bitstamp",100,BASE-60),BASE)).toBe(true);
    expect(s.snapshot(BASE)[0]).toMatchObject({requiredFeedsHealthy:false,liveVenueCount:2,compositePrice:null});
    expect(s.accept(tick("kraken",100.1,BASE-80),BASE)).toBe(true);
    const view=s.snapshot(BASE)[0]!;
    expect(view.requiredFeedsHealthy).toBe(true);
    expect(view.compositePrice).toBe(100);
    expect(view.sources.find(v=>v.source==="kraken")).toMatchObject({eventAt:BASE-80,receivedAt:BASE,ageMs:80,latencyMs:80});
    expect(s.snapshot(BASE+4_001)[0]).toMatchObject({requiredFeedsHealthy:false,liveVenueCount:0,compositePrice:null});
  });
  it("rejects replay, future, invalid, duplicate and out-of-order events",()=>{
    const s=new SpotObservationStore();
    expect(s.accept(tick("coinbase",100,BASE-4001),BASE)).toBe(false);
    expect(s.accept(tick("coinbase",100,BASE+1),BASE)).toBe(false);
    expect(s.accept(tick("coinbase",NaN,BASE),BASE)).toBe(false);
    expect(s.accept(tick("coinbase",100,BASE-100),BASE)).toBe(true);
    expect(s.accept(tick("coinbase",100,BASE-10),BASE)).toBe(false);
    expect(s.accept(tick("coinbase",100,BASE-101,"2"),BASE)).toBe(false);
    expect(s.accepted).toBe(1);
  });
  it("rejects disagreement and clears the critical venue immediately on disconnect",()=>{
    const s=new SpotObservationStore();
    s.accept(tick("coinbase",100,BASE),BASE);
    s.accept(tick("kraken",101,BASE),BASE);
    expect(s.snapshot(BASE)[0]).toMatchObject({requiredFeedsHealthy:false,compositePrice:null});
    s.accept(tick("kraken",100,BASE,"2"),BASE);
    expect(s.snapshot(BASE)[0]?.requiredFeedsHealthy).toBe(true);
    s.disconnect("kraken");
    expect(s.snapshot(BASE)[0]).toMatchObject({requiredFeedsHealthy:false,liveVenueCount:1});
  });
});

class MockSocket implements PilotSocket {
  sent:string[]=[];closed=false;
  private listeners:Record<string,((event:{data:unknown})=>void)[]>={};
  send(data:string){this.sent.push(data);}
  close(){this.closed=true;}
  addEventListener(type:"message"|"close"|"error",listener:((event:{data:unknown})=>void)|(()=>void)){(this.listeners[type]??=[]).push(listener);}
  emit(data:unknown){for(const listener of this.listeners["message"]??[])listener({data});}
}
describe("bounded single collector",()=>{
  it("opens exactly one socket per venue, ignores heartbeat-only connections, reconnects and closes at deadline",async()=>{
    vi.useFakeTimers();vi.setSystemTime(BASE);
    const sockets:MockSocket[]=[];
    const open=vi.fn(async()=>{const socket=new MockSocket();sockets.push(socket);return socket;});
    const pilot=new PublicSpotPilot(open,Date.now,()=>0.5);
    expect(pilot.start()).toBe(true);expect(pilot.start()).toBe(false);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(3);
    expect(sockets[0]?.sent).toHaveLength(1);
    expect(sockets[2]?.sent).toHaveLength(5);
    sockets[0]?.emit(JSON.stringify({type:"heartbeat"}));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets.slice(0,3).every(s=>s.closed)).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(open).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(PILOT_MS-11_000);
    expect(pilot.snapshot().active).toBe(false);
    expect(sockets.every(s=>s.closed)).toBe(true);
  });
  it("does not accept a delayed socket after stopping",async()=>{
    let resolve!:(s:MockSocket)=>void;
    const late=new MockSocket();
    const pilot=new PublicSpotPilot(()=>new Promise(r=>{resolve=r;}),()=>BASE);
    pilot.start();pilot.stop();resolve(late);
    await Promise.resolve();expect(late.closed).toBe(true);
    expect(pilot.snapshot().assets.every(a=>a.liveVenueCount===0)).toBe(true);
  });
});
const market=(series:string,now=BASE)=>({ticker:series+"-TEST",market_type:"binary",status:"open",open_time:new Date(now-30_000).toISOString(),close_time:new Date(now+870_000).toISOString(),yes_ask_dollars:"0.54"});
const valid=(series="KXBTC15M",now=BASE)=>Response.json({markets:[market(series,now)]});
describe("public-only shared quote coordinator",()=>{
  it("deduplicates concurrent requests and retains original receipt timestamp until expiration",async()=>{
    let now=BASE;
    const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>valid());
    const q=new PublicKalshiPilot(fetcher,()=>now);
    const values=await Promise.all(Array.from({length:25},()=>q.read("KXBTC15M")));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(values.every(v=>v.status===200&&v.receivedAt===BASE)).toBe(true);
    now+=500;
    expect((await q.read("KXBTC15M")).receivedAt).toBe(BASE);
    now+=500;await q.read("KXBTC15M");
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [url,opts]=fetcher.mock.calls[0]!;
    expect(String(url)).toContain("https://external-api.kalshi.com/trade-api/v2/markets?");
    expect(opts).toMatchObject({method:"GET",redirect:"error",headers:{Accept:"application/json"}});
  });
  it("honors 429 globally, including cached series, and uses the full Retry-After",async()=>{
    let now=BASE;
    const fetcher=vi.fn<typeof fetch>().mockImplementationOnce(async()=>valid()).mockImplementationOnce(async()=>new Response("",{status:429,headers:{"Retry-After":"90"}}));
    const q=new PublicKalshiPilot(fetcher,()=>now);
    await q.read("KXBTC15M");now+=1000;
    expect(await q.read("KXETH15M")).toMatchObject({status:429,retryAfterMs:90_000});
    expect(await q.read("KXBTC15M")).toMatchObject({status:429,body:null});
    now+=89_999;
    expect((await q.read("KXSOL15M")).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(2);
    now+=1;fetcher.mockImplementationOnce(async()=>valid("KXSOL15M",now));
    expect((await q.read("KXSOL15M")).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("does not fetch unapproved series, arbitrary URLs or concurrent distinct series",async()=>{
    const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>valid());
    const q=new PublicKalshiPilot(fetcher,()=>BASE);
    expect((await q.read("https://evil.example")).status).toBe(400);
    expect((await q.read("KXGOLD15M")).status).toBe(400);
    expect((await q.read("KXZEC15M")).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    const a=q.read("KXBTC15M");const b=q.read("KXETH15M");
    expect((await b).status).toBe(503);await a;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("fails closed on ambiguous or expired contract records",async()=>{
    let now=BASE;
    const fetcher=vi.fn<typeof fetch>().mockImplementationOnce(async()=>Response.json({markets:[market("KXBTC15M"),{...market("KXBTC15M"),ticker:"KXBTC15M-DUP"}]}))
      .mockImplementationOnce(async()=>valid("KXBTC15M",BASE-900_000));
    const q=new PublicKalshiPilot(fetcher,()=>now);
    expect(await q.read("KXBTC15M")).toMatchObject({status:404,receivedAt:null});
    now+=1000;expect(await q.read("KXBTC15M")).toMatchObject({status:404,receivedAt:null});
  });
});

describe("isolated Cloudflare ingress",()=>{
  const key="x".repeat(40);
  const req=(path:string,method="GET",auth=key)=>new Request("https://stage.example"+path,{method,headers:{Authorization:"Bearer "+auth}});
  it("does not touch the Durable Object if disabled or unauthorized",async()=>{
    const fetch=vi.fn(async()=>Response.json({ok:true}));
    const get=vi.fn(()=>({fetch}));
    const STREAM={idFromName:vi.fn(()=>null),get};
    expect((await worker.fetch(req("/pilot/snapshot"),{STREAM})).status).toBe(404);
    expect((await worker.fetch(req("/pilot/snapshot","GET","wrong"),{STREAM,MARKET_STREAM_PILOT_ENABLED:"on",MARKET_STREAM_PILOT_SECRET:key})).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
    expect((await worker.fetch(req("/pilot/snapshot"),{STREAM,MARKET_STREAM_PILOT_ENABLED:"on",MARKET_STREAM_PILOT_SECRET:key})).status).toBe(200);
    expect(STREAM.idFromName).toHaveBeenCalledWith("bounded-public-market-pilot-v1");
  });
  it("has no order or arbitrary proxy routes and refuses an inactive quote",async()=>{
    const ctx={storage:{get:vi.fn(async()=>undefined),put:vi.fn(async()=>{})}};
    const STREAM={idFromName:()=>null,get:()=>({fetch:async()=>Response.json({})})};
    const pilot=new MarketStreamPilot(ctx,{STREAM,MARKET_STREAM_PILOT_ENABLED:"on",MARKET_STREAM_PILOT_SECRET:key});
    expect((await pilot.fetch(req("/orders","POST"))).status).toBe(404);
    expect((await pilot.fetch(req("/pilot/quote?series=KXBTC15M"))).status).toBe(503);
    expect((await pilot.fetch(req("/pilot/snapshot"))).status).toBe(200);
    expect(ctx.storage.put).not.toHaveBeenCalled();
  });
  it("reserves a durable once-a-day pilot budget before any collector starts",async()=>{
    const ctx={storage:{get:vi.fn(async()=>new Date().toISOString().slice(0,10)),put:vi.fn(async()=>{})}};
    const STREAM={idFromName:()=>null,get:()=>({fetch:async()=>Response.json({})})};
    const pilot=new MarketStreamPilot(ctx as never,{STREAM,MARKET_STREAM_PILOT_ENABLED:"on",MARKET_STREAM_PILOT_SECRET:key});
    expect((await pilot.fetch(req("/pilot/start","POST"))).status).toBe(429);
    expect(ctx.storage.put).not.toHaveBeenCalled();
  });
});
