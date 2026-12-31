import { beforeEach, describe, expect, it, vi } from "vitest";
import { runIngest } from "./ingest.server";
import { createIngestTiming } from "./ingest-timing";
import { coinbaseRange, krakenBars } from "../spot.server";
import { kalshiGet } from "../kalshi.server";
import { logChecks, type Admin } from "./server/admin";
import { ProviderHttpError, HISTORY_COOLDOWN_KEY } from "./history-cooldown";
import { createEmptyHistoryRetry } from "./history-recovery";
import { ASSETS } from "./assets";

vi.mock("../spot.server", () => ({ coinbaseRange: vi.fn(), krakenBars: vi.fn() }));
vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn(), sha256Hex: vi.fn() }));
vi.mock("./server/admin", () => ({ logChecks: vi.fn() }));
const coins = ASSETS.filter(a => a.kind === "crypto");

function db(now:number, previousMinutes=1) {
  const t = new Date(Math.floor(now/60000)*60000-previousMinutes*60000).toISOString();
  const bounds = {candles:Object.fromEntries(coins.map(a=>[a.id,{min:t,max:t,n:1}])),windows:{}};
  const writes=vi.fn().mockResolvedValue({error:null});
  const scan=vi.fn().mockResolvedValue({error:null,data:[]});
  const krakenScan=vi.fn().mockResolvedValue({error:null,data:[]});
  const upsert=vi.fn((_rows:unknown,_options:unknown)=>({abortSignal:writes}));
  const cooldown=vi.fn().mockResolvedValue({error:null,data:null});
  function chain(end:ReturnType<typeof vi.fn>) {
    const result={abortSignal:end,select:vi.fn(),eq:vi.fn(),gte:vi.fn(),lt:vi.fn(),order:vi.fn(),range:vi.fn(),maybeSingle:vi.fn()};
    for(const fn of [result.select,result.eq,result.gte,result.lt,result.order,result.range,result.maybeSingle]) fn.mockReturnValue(result);
    return result;
  }
  const cooldownQuery=chain(cooldown);
  cooldownQuery.abortSignal=vi.fn().mockReturnValue(cooldownQuery);
  cooldownQuery.maybeSingle=cooldown;
  const admin={
    rpc:vi.fn().mockReturnValue({abortSignal:vi.fn().mockResolvedValue({data:bounds,error:null})}),
    from:vi.fn((table:string)=> {
      if(table!=="candles")return cooldownQuery;
      const query={...chain(scan),limit:vi.fn(()=>({abortSignal:krakenScan})),upsert};
      // All fluent builders must retain limit/upsert for both timestamp scans.
      for(const fn of [query.select,query.eq,query.gte,query.lt,query.order,query.range])fn.mockReturnValue(query);
      return query;
    }),
  } as unknown as Admin;
  return {admin,writes,scan,krakenScan,upsert};
}
const candle=(end:number)=>[{t:end-60000,o:100,h:101,l:99,c:100,v:1}];

describe("independent candle persistence",()=>{
  beforeEach(()=>vi.resetAllMocks());
  it("commits all five recent assets before waiting for the independent Kalshi lane or gap scan",async()=>{
    const now=Date.now();
    const {admin,writes,scan}=db(now);
    let release!:()=>void;
    const pending=new Promise<void>(r=>{release=r;});
    vi.mocked(kalshiGet).mockImplementation(async()=>{await pending;throw new Error("Kalshi unavailable");});
    vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
    const run=runIngest(admin,now);
    try {
      await vi.waitFor(()=>expect(writes).toHaveBeenCalledTimes(5));
      expect(scan).not.toHaveBeenCalled();
    } finally {release();}
    const result=await run;
    expect(result.candles).toBeGreaterThanOrEqual(5);
    expect(result.health.healthy).toBe(false);
  });
  it("persists the first real 429 cooldown before slow Kalshi settles and skips remaining Coinbase requests",async()=>{
    const now=Date.now();
    const {admin,writes,scan}=db(now);
    let release!:()=>void;
    const pending=new Promise<void>(r=>{release=r;});
    vi.mocked(kalshiGet).mockImplementation(async()=>{await pending;throw new Error("Kalshi unavailable");});
    vi.mocked(coinbaseRange).mockImplementationOnce(async(_product,_start,end)=>candle(end))
      .mockRejectedValueOnce(new ProviderHttpError("api.exchange.coinbase.com",429,"600"));
    const run=runIngest(admin,now);
    try {
      await vi.waitFor(()=>expect(logChecks).toHaveBeenCalledWith(admin,[expect.objectContaining({fingerprint:HISTORY_COOLDOWN_KEY,ok:false})],expect.any(AbortSignal)));
      expect(writes).toHaveBeenCalledTimes(1);
      expect(scan).not.toHaveBeenCalled();
      expect(coinbaseRange).toHaveBeenCalledTimes(2);
    } finally {release();}
    const result=await run;
    expect(result.candles).toBe(1);
    expect(result.health.healthy).toBe(false);
    expect(coinbaseRange).toHaveBeenCalledTimes(2);
  });
  it("collects all five spot assets without reading Kalshi or writing settlements",async()=>{
    const now=Date.now();
    const {admin,writes}=db(now);
    vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
    vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
    const result=await runIngest(admin,now,"spot");
    expect(kalshiGet).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalledWith("kalshi_windows");
    expect(writes.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(vi.mocked(coinbaseRange).mock.calls.map(([product])=>product)).toEqual(
      expect.arrayContaining(coins.map(asset=>asset.coinbase)),
    );
    expect(result.health.healthy).toBe(true);
    expect(result.health.data.map(row=>row.status)).toEqual(Array(5).fill("fresh"));
  });
  it("recovers the largest historical gap after recent spot writes, not an earlier empty minute",async()=>{
    const now=Date.now(), end=Math.floor(now/60000)*60000;
    const {admin,scan}=db(now,3); // pre-run history is stale, recent persistence fixes it
    const start=Math.ceil((now-4.5*86400000)/60000)*60000;
    scan.mockResolvedValue({error:null,data:[start,start+120000,end-60000].map(t=>({t:new Date(t).toISOString()}))});
    vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
    vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
    const result=await runIngest(admin,now,"spot");
    expect(result.requests).toBe(11);
    expect(coinbaseRange).toHaveBeenCalledTimes(6);
    expect(vi.mocked(coinbaseRange).mock.calls.at(-1)?.slice(1)).toEqual([end-301*60000,end-60000]);
    expect(kalshiGet).not.toHaveBeenCalled();
  });
  it("does not count a failed persistence as a successful candle job",async()=>{
    const now=Date.now();
    const {admin,writes}=db(now);
    writes.mockResolvedValue({error:{message:"database unavailable"}});
    vi.mocked(kalshiGet).mockRejectedValue(new Error("Kalshi unavailable"));
    vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
    const result=await runIngest(admin,now);
    expect(result.candles).toBe(0);
    expect(result.health.healthy).toBe(false);
    expect(result.health.requests.filter(r=>r.provider==="coinbase").every(r=>r.status==="failed")).toBe(true);
  });
});

it("does not repeat an empty short historical request but still refreshes every recent asset",async()=>{
  vi.resetAllMocks();
  const now=Date.now(), end=Math.floor(now/60000)*60000, start=Math.ceil((now-4.5*86400000)/60000)*60000;
  const {admin,scan}=db(now);
  const missing=start+5*60000;
  const stamps=Array.from({length:(end-start)/60000},(_,i)=>start+i*60000).filter(t=>t!==missing).map(t=>({t:new Date(t).toISOString()}));
  const queue=()=>{for(let i=0;i<stamps.length;i+=1000)scan.mockResolvedValueOnce({error:null,data:stamps.slice(i,i+1000)});};
  vi.mocked(coinbaseRange).mockImplementation(async(_product,from,to)=>from===missing?[]:candle(to));
  vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
  const guard=createEmptyHistoryRetry();
  queue();
  const first=await runIngest(admin,now,"spot",guard);
  queue();
  const second=await runIngest(admin,now,"spot",guard);
  expect(first.requests).toBe(11);
  expect(second.requests).toBe(10);
  expect(second.health.optionalHistoryDeferred?.asset).toBeDefined();
  expect(second.health.healthy).toBe(true);
  expect(coinbaseRange).toHaveBeenCalledTimes(11);
});

it("skips only exact persisted Kraken timestamps and still inserts a historical hole and the newest bar",async()=>{
  vi.resetAllMocks();
  const now=Date.now(), end=Math.floor(now/60000)*60000;
  const {admin,krakenScan,upsert}=db(now);
  const bars=Array.from({length:720},(_,i)=>({t:end-(720-i)*60000,o:100,h:101,l:99,c:100,v:1}));
  const missing=new Set([bars[100]!.t,bars[719]!.t]);
  krakenScan.mockResolvedValue({error:null,data:bars.filter(b=>!missing.has(b.t)).map(b=>({t:new Date(b.t).toISOString()}))});
  vi.mocked(krakenBars).mockResolvedValue({bars,current:null,filled:0});
  vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
  const result=await runIngest(admin,now,"spot");
  const krakenWrites=upsert.mock.calls.map(([rows])=>rows as {source:string;t:string}[]).filter(rows=>rows[0]?.source==="kraken");
  expect(krakenWrites).toHaveLength(5);
  for(const batch of krakenWrites)expect(batch.map(row=>Date.parse(row.t))).toEqual([...missing]);
  expect(result.health.krakenAlreadyStored).toBe(3590);
  expect(result.health.requests.filter(r=>r.provider==="kraken").map(r=>r.rows)).toEqual(Array(5).fill(720));
});

it("falls back to the original full insert-ignore write on an uncertain Kraken timestamp read",async()=>{
  vi.resetAllMocks();
  const now=Date.now(),end=Math.floor(now/60000)*60000;
  const {admin,krakenScan,upsert}=db(now);
  // Invalid ordering is not proof that these exact rows were already stored.
  krakenScan.mockResolvedValue({error:null,data:[{t:new Date(end-60000).toISOString()},{t:new Date(end-120000).toISOString()}]});
  const bars=[...candle(end-60000),...candle(end)];
  vi.mocked(krakenBars).mockResolvedValue({bars,current:null,filled:0});
  vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
  const result=await runIngest(admin,now,"spot");
  expect(result.health.krakenAlreadyStored).toBe(0);
  expect(upsert.mock.calls.map(([rows])=>rows as {source:string}[]).filter(rows=>rows[0]?.source==="kraken").map(rows=>rows.length)).toEqual(Array(5).fill(2));
});

it("rechecks one delayed newest Coinbase candle instead of spending the optional request on old history",async()=>{
  vi.resetAllMocks();
  const now=Date.now(),end=Math.floor(now/60000)*60000;
  const {admin,scan}=db(now,2);
  vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
  let btcCalls=0;
  vi.mocked(coinbaseRange).mockImplementation(async(product,_start,to)=>product==="BTC-USD"&&++btcCalls===1?candle(to-60000):candle(to));
  const result=await runIngest(admin,now,"spot");
  expect(result.health.recentRecheck).toEqual({asset:"BTC",rows:1});
  expect(coinbaseRange).toHaveBeenCalledTimes(6);
  expect(vi.mocked(coinbaseRange).mock.calls.at(-1)).toEqual(["BTC-USD",end-60000,end]);
  expect(scan).not.toHaveBeenCalled();
});

it("persists a real rate limit on a recent recheck, with no extra history request",async()=>{
  vi.resetAllMocks();
  const now=Date.now();
  const {admin,scan}=db(now,2);
  vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
  let btcCalls=0;
  vi.mocked(coinbaseRange).mockImplementation(async(product,_start,to)=>{
    if(product==="BTC-USD"){
      if(++btcCalls===1)return candle(to-60000);
      throw new ProviderHttpError("api.exchange.coinbase.com",429,"600");
    }
    return candle(to);
  });
  const result=await runIngest(admin,now,"spot");
  expect(result.health.recentRecheck).toEqual({asset:"BTC",rows:0});
  expect(result.health.healthy).toBe(false);
  expect(coinbaseRange).toHaveBeenCalledTimes(6);
  expect(scan).not.toHaveBeenCalled();
  expect(logChecks).toHaveBeenCalledWith(admin,[expect.objectContaining({fingerprint:HISTORY_COOLDOWN_KEY,ok:false})],expect.any(AbortSignal));
});


it("measures actual spot provider, database, and row preparation work without extra requests", async () => {
  vi.resetAllMocks();
  const now = Date.now();
  const { admin } = db(now);
  vi.mocked(coinbaseRange).mockImplementation(async(_product,_start,end)=>candle(end));
  vi.mocked(krakenBars).mockResolvedValue({bars:[],current:null,filled:0});
  let t = 0;
  const timing = createIngestTiming(() => t++);
  const result = await runIngest(admin, now, "spot", createEmptyHistoryRetry(), timing);
  const stats = timing.snapshot();
  expect(result.health.healthy).toBe(true);
  expect(result.requests).toBe(stats.provider.calls);
  expect(stats.provider.calls).toBeGreaterThanOrEqual(10);
  expect(stats.database.calls).toBeGreaterThanOrEqual(12);
  expect(stats.rowPreparation.calls).toBeGreaterThanOrEqual(15);
  expect(stats.provider.inFlight + stats.database.inFlight + stats.rowPreparation.inFlight).toBe(0);
  expect(kalshiGet).not.toHaveBeenCalled();
  expect(vi.mocked(coinbaseRange).mock.calls.length + vi.mocked(krakenBars).mock.calls.length).toBe(stats.provider.calls);
});

it("records fatal initial database timing even when ingestion cannot return a result", async () => {
  vi.resetAllMocks();
  const now = Date.now();
  const { admin } = db(now);
  vi.mocked(admin.rpc).mockImplementationOnce(() => ({ abortSignal: () => Promise.reject(new Error("unavailable")) }) as never);
  let t = 0;
  const timing = createIngestTiming(() => t++);
  await expect(runIngest(admin, now, "spot", createEmptyHistoryRetry(), timing)).rejects.toThrow("unavailable");
  expect(timing.snapshot()).toMatchObject({ database: { calls: 1, inFlight: 0, workMs: 1 }, provider: { calls: 0 }, rowPreparation: { calls: 0 } });
  expect(coinbaseRange).not.toHaveBeenCalled();
  expect(krakenBars).not.toHaveBeenCalled();
});
