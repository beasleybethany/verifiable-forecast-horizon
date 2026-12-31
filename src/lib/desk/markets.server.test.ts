import { afterEach, describe, expect, it, vi } from "vitest";

const { get, assertAvailable } = vi.hoisted(() => ({ get: vi.fn(), assertAvailable: vi.fn() }));
vi.mock("../kalshi.server", () => ({ kalshiGet: get, assertPublicAvailable: assertAvailable, sha256Hex: vi.fn(async () => "rules-hash") }));

const now = Date.parse("2026-12-21T07:21:00Z");
const end = Date.parse("2026-12-21T07:30:00Z");
const start = end - 900_000;

function response(ticker: string, closeTime = end) {
  return {
    signed: false,
    url: "https://api.kalshi.com/trade-api/v2/markets",
    body: { markets: [{
      ticker, status: "active", market_type: "binary",
      open_time: new Date(closeTime - 900_000).toISOString(), close_time: new Date(closeTime).toISOString(),
      yes_ask_dollars: "0.52", no_ask_dollars: "0.50",
    }] },
  };
}
const empty = { signed: false, url: "https://api.kalshi.com/trade-api/v2/markets", body: { markets: [] } };
const listing = (series: string) => `/markets?series_ticker=${series}&status=open&limit=5`;
const btc = "KXBTC15M-WINDOW";

afterEach(() => {
  get.mockReset();
  assertAvailable.mockReset();
  vi.useRealTimers();
  vi.resetModules();
});

describe("current Kalshi market reads", () => {
  it("shares overlapping desk/worker requests and expires completed quotes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { loadMarkets } = await import("./markets.server");
    let finish!: (value: ReturnType<typeof response>) => void;
    const shared = new Promise<ReturnType<typeof response>>((resolve) => { finish = resolve; });
    get.mockImplementation(async (path: string) => path === listing("KXBTC15M") ? shared : empty);
    const [all, worker] = [loadMarkets(now, []), loadMarkets(now, [], "crypto")];
    expect(get.mock.calls.filter(([p]) => p === listing("KXBTC15M"))).toHaveLength(1);
    vi.setSystemTime(now + 500);
    finish(response(btc));
    for (const result of await Promise.all([all, worker])) {
      expect(result.views).toMatchObject([{ ticker: btc, fetchedAt: now + 500, windowStart: start }]);
    }

    vi.setSystemTime(now + 1500);
    get.mockImplementation(async (path: string) => path === `/markets?tickers=${btc}` ? response(btc) : empty);
    expect((await loadMarkets(now + 1500, [], "crypto")).views).toMatchObject([{ ticker: btc, fetchedAt: now + 1500 }]);
    expect(get).toHaveBeenCalledWith(`/markets?tickers=${btc}`);
  });

  it("drops a quote if its contract expires before the rest of the batch completes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(end - 500);
    const { loadMarkets } = await import("./markets.server");
    get.mockImplementation(async (path: string) => {
      if (path === listing("KXBTC15M")) return response(btc);
      vi.setSystemTime(end);
      return empty;
    });
    const errors: string[] = [];
    expect((await loadMarkets(end - 500, errors, "crypto")).views).toEqual([]);
    expect(errors).toContain("KXBTC15M: contract closed while quotes were loading");
  });

  it("shares a failure without saving it as a quote", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { loadMarkets } = await import("./markets.server");
    get.mockRejectedValue(new Error("Kalshi HTTP 429"));
    const a: string[] = [], b: string[] = [];
    for (const result of await Promise.all([loadMarkets(now, a, "crypto"), loadMarkets(now, b, "crypto")])) {
      expect(result.views).toEqual([]);
    }
    expect(a).toEqual(b);
    expect(a).toContain("KXBTC15M: Kalshi HTTP 429");
    expect(get).toHaveBeenCalledTimes(5);

    get.mockImplementation(async (path: string) => path === listing("KXBTC15M") ? response(btc) : empty);
    expect((await loadMarkets(now, [], "crypto")).views).toMatchObject([{ ticker: btc }]);
  });

  it("lets subsequent callers recover when a server invocation leaves a read hanging", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { loadMarkets } = await import("./markets.server");
    get.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue(empty);
    const errors: string[] = [];
    const first = loadMarkets(now, errors, "crypto");
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await first).views).toEqual([]);
    expect(errors).toContain("KXBTC15M: Kalshi market read timed out");
    get.mockImplementation(async (path: string) => path === listing("KXBTC15M") ? response(btc) : empty);
    expect((await loadMarkets(Date.now(), [], "crypto")).views).toMatchObject([{ ticker: btc }]);
  });

});

it("offers original snapshots only for verified current markets and not in the public result shape", async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const {loadMarkets}=await import("./markets.server");
  const valid=response(btc);
  Object.assign(valid.body.markets[0]!,{
    strike_type:"greater_or_equal",floor_strike:100,rules_primary:"If the price is at least 100, the market resolves to Yes.",
  });
  get.mockImplementation(async (path:string)=>path===listing("KXBTC15M") ? valid
    : path===listing("KXETH15M") ? response("KXETH15M-WINDOW") : empty);
  const collect=vi.fn();
  const result=await loadMarkets(now,[],"crypto",collect);
  expect(collect.mock.calls).toEqual([["KXBTC15M",{market:valid.body.markets[0],fetchedAt:now}]]);
  expect(Object.keys(result).sort()).toEqual(["signed","views"]);
});

describe("completed process-local quote cache", () => {
  it("only shares identical paths, preserves actual receipt time, and expires at 1s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { readMarkets } = await import("./markets.server");
    const path = listing("KXBTC15M");
    get.mockResolvedValue(response(btc));
    const first = await readMarkets(path);
    vi.setSystemTime(now + 999);
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: first.fetchedAt });
    expect(get).toHaveBeenCalledTimes(1);
    await readMarkets(listing("KXETH15M"));
    expect(get).toHaveBeenCalledTimes(2);
    vi.setSystemTime(now + 1000);
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: now + 1000 });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("does not cache an empty or rejected response, and recovers on the next read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { readMarkets } = await import("./markets.server");
    const path = listing("KXBTC15M");
    get.mockResolvedValueOnce(empty).mockRejectedValueOnce(new Error("read failed")).mockResolvedValue(response(btc));
    expect((await readMarkets(path)).body.markets).toEqual([]);
    await expect(readMarkets(path)).rejects.toThrow("read failed");
    expect((await readMarkets(path)).body.markets).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it.each(["Kalshi HTTP 429", "Kalshi network failure on both production hosts"])("does not return saved responses during %s", async reason => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { readMarkets } = await import("./markets.server");
    const path = listing("KXBTC15M");
    get.mockResolvedValue(response(btc));
    await readMarkets(path);
    vi.setSystemTime(now + 200);
    assertAvailable.mockImplementation(() => { throw new Error(reason); });
    await expect(readMarkets(path)).rejects.toThrow(reason);
    expect(get).toHaveBeenCalledTimes(1);
    assertAvailable.mockReset();
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: now + 200 });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does not reuse a completed listing across a market close or future opening", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(end - 200);
    const { readMarkets } = await import("./markets.server");
    get.mockResolvedValueOnce(response(btc)).mockResolvedValueOnce(response("KXBTC15M-NEXT", end + 900_000));
    const path = listing("KXBTC15M");
    await readMarkets(path);
    vi.setSystemTime(end);
    expect((await readMarkets(path)).body.markets[0]?.ticker).toBe("KXBTC15M-NEXT");
    expect(get).toHaveBeenCalledTimes(2);
    const futurePath = listing("KXETH15M");
    get.mockResolvedValue(response("KXETH15M-NEXT", end + 900_000));
    vi.setSystemTime(end - 200);
    await readMarkets(futurePath);
    vi.setSystemTime(end);
    await readMarkets(futurePath);
    expect(get).toHaveBeenCalledTimes(4);
  });

  it("does not reuse a quote captured before a scheduled checkpoint minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const checkpoint = start + 12 * 60_000;
    vi.setSystemTime(checkpoint - 250);
    const { readMarkets } = await import("./markets.server");
    get.mockResolvedValue(response(btc));
    const path = listing("KXBTC15M");
    await readMarkets(path);
    vi.setSystemTime(checkpoint);
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: checkpoint });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("bounds completed cache size without resetting receipt time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { readMarkets } = await import("./markets.server");
    get.mockResolvedValue(response(btc));
    for (let i = 0; i < 33; i++) await readMarkets("/markets?tickers=" + i);
    expect(get).toHaveBeenCalledTimes(33);
    await readMarkets("/markets?tickers=32");
    expect(get).toHaveBeenCalledTimes(33);
    await readMarkets("/markets?tickers=0");
    expect(get).toHaveBeenCalledTimes(34);
  });

  it("does not save a response if cooldown starts during the in-flight request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const { readMarkets } = await import("./markets.server");
    let finish!: (value: ReturnType<typeof response>) => void;
    get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(response(btc));
    const path = listing("KXBTC15M");
    const first = readMarkets(path);
    assertAvailable.mockImplementation(() => { throw new Error("Kalshi HTTP 429"); });
    finish(response(btc));
    await first;
    assertAvailable.mockReset();
    vi.setSystemTime(now + 100);
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: now + 100 });
    expect(get).toHaveBeenCalledTimes(2);
  });
});

it("loads only the selected market on cold open and rollover, retaining original timestamps", async () => {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const {loadMarkets}=await import("./markets.server");
  get.mockResolvedValue(response(btc));
  expect((await loadMarkets(now, [], "BTC")).views).toMatchObject([{asset:"BTC", ticker:btc, fetchedAt:now}]);
  expect(get.mock.calls.map(([path])=>path)).toEqual([listing("KXBTC15M")]);
  vi.setSystemTime(now+2000);
  await loadMarkets(now+2000, [], "BTC");
  expect(get.mock.calls.map(([path])=>path)).toEqual([listing("KXBTC15M"), `/markets?tickers=${btc}`]);
  vi.setSystemTime(end);
  get.mockResolvedValue(response("KXBTC15M-NEXT",end+900_000));
  expect((await loadMarkets(end, [], "BTC")).views).toMatchObject([{ticker:"KXBTC15M-NEXT",fetchedAt:end}]);
  expect(get.mock.calls.map(([path])=>path)).toEqual([listing("KXBTC15M"), `/markets?tickers=${btc}`, listing("KXBTC15M")]);
});

it("selected asset still honors a real provider cooldown, no alternate path", async () => {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const {loadMarkets}=await import("./markets.server");
  assertAvailable.mockImplementation(()=>{throw Error("Kalshi 429");});
  const errors:string[]=[];
  expect((await loadMarkets(now,errors,"BTC")).views).toEqual([]);
  expect(errors).toEqual(["KXBTC15M: Kalshi 429"]);
  expect(get).not.toHaveBeenCalled();
});

describe("fresh completed explicit ticker batches", () => {
 const eth="KXETH15M-WINDOW";
 const batchPath=`/markets?tickers=${btc},${eth}`;
 const selectedPath=`/markets?tickers=${btc}`;
 const batch=()=>({ ...response(btc),body:{markets:[...response(btc).body.markets,...response(eth).body.markets]} });
 it("serves one selected ticker from a fresh complete batch, with original timestamp and no added network call",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  get.mockResolvedValueOnce(batch()).mockResolvedValueOnce(response(btc));
  const first=await readMarkets(batchPath);
  vi.setSystemTime(now+900);
  const second=await readMarkets(selectedPath);
  expect(second.fetchedAt).toBe(first.fetchedAt);
  expect(second.body.markets.map(m=>m.ticker)).toEqual([btc]);
  expect(get).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now+1001);
  expect((await readMarkets(selectedPath)).fetchedAt).toBe(now+1001);
  expect(get).toHaveBeenCalledTimes(2);
 });
 it.each(["partial","duplicate","unexpected"] as const)("does not share a %s batch",async variant=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  const source=batch();
  source.body.markets=variant==="partial"?[source.body.markets[0]!]:variant==="duplicate"?[source.body.markets[0]!,source.body.markets[0]!]:[source.body.markets[0]!,response("KXSOL15M-WINDOW").body.markets[0]!];
  get.mockResolvedValueOnce(source).mockResolvedValueOnce(response(btc));
  await readMarkets(batchPath);
  vi.setSystemTime(now+100);
  expect((await readMarkets(selectedPath)).fetchedAt).toBe(now+100);
  expect(get).toHaveBeenCalledTimes(2);
 });
 it("does not share an explicit batch during cooldown or across a checkpoint boundary",async()=>{
  vi.useFakeTimers({toFake:["Date"]});const checkpoint=start+12*60_000;
  vi.setSystemTime(checkpoint-200);
  const {readMarkets}=await import("./markets.server");
  get.mockResolvedValueOnce(batch()).mockResolvedValueOnce(response(btc));
  await readMarkets(batchPath);
  vi.setSystemTime(checkpoint);
  expect((await readMarkets(selectedPath)).fetchedAt).toBe(checkpoint);
  expect(get).toHaveBeenCalledTimes(2);
  assertAvailable.mockImplementation(()=>{throw Error("Kalshi 429");});
  await expect(readMarkets(selectedPath)).rejects.toThrow("Kalshi 429");
  expect(get).toHaveBeenCalledTimes(2);
 });
 it("does not broaden a selected quote or share a listing",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  get.mockResolvedValueOnce(response(btc)).mockResolvedValueOnce(batch()).mockResolvedValueOnce(response(btc));
  await readMarkets(selectedPath);
  await readMarkets(batchPath);
  await readMarkets(listing("KXBTC15M"));
  expect(get).toHaveBeenCalledTimes(3);
 });
});
it("uses a newer matching batch instead of an older exact cached response",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  const eth="KXETH15M-WINDOW";
  const selected=`/markets?tickers=${btc}`, batch=`/markets?tickers=${btc},${eth}`;
  const recent={...response(btc),body:{markets:[...response(btc).body.markets,...response(eth).body.markets]}};
  get.mockResolvedValueOnce(response(btc)).mockResolvedValueOnce(recent);
  await readMarkets(selected);
  vi.setSystemTime(now+200);
  await readMarkets(batch);
  vi.setSystemTime(now+400);
  expect((await readMarkets(selected)).fetchedAt).toBe(now+200);
  expect(get).toHaveBeenCalledTimes(2);
});

describe("recent overlapping in-flight explicit ticker batches",()=>{
 const eth="KXETH15M-WINDOW",batchPath=`/markets?tickers=${btc},${eth}`,selectedPath=`/markets?tickers=${btc}`;
 const batch=()=>({...response(btc),body:{markets:[...response(btc).body.markets,...response(eth).body.markets]}});
 it("shares a complete pending superset and keeps its real receipt timestamp",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  let finish!:(value:ReturnType<typeof batch>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const worker=readMarkets(batchPath);
  vi.setSystemTime(now+100);
  const desk=readMarkets(selectedPath);
  expect(get).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now+200);finish(batch());
  expect((await worker).body.markets).toHaveLength(2);
  expect(await desk).toMatchObject({fetchedAt:now+200,body:{markets:[{ticker:btc}]}});
  expect(get).toHaveBeenCalledTimes(1);
 });
 it.each(["partial","duplicate","unexpected"] as const)("requests only the original narrow path after a %s batch",async variant=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  let finish!:(value:ReturnType<typeof batch>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(response(btc));
  const first=readMarkets(batchPath),second=readMarkets(selectedPath),third=readMarkets(selectedPath);
  const incomplete=batch();
  incomplete.body.markets=variant==="partial"?[response(btc).body.markets[0]!]:variant==="duplicate"?[response(btc).body.markets[0]!,response(btc).body.markets[0]!]:[response(btc).body.markets[0]!,response("KXSOL15M-WINDOW").body.markets[0]!];
  finish(incomplete);
  await first;
  for(const result of await Promise.all([second,third]))expect(result.body.markets.map(m=>m.ticker)).toEqual([btc]);
  expect(get.mock.calls.map(([path])=>path)).toEqual([batchPath,selectedPath]);
 });
 it("does not retry the narrow read after the shared provider failure",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  let fail!:(reason:Error)=>void;
  get.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=reject;}));
  const first=readMarkets(batchPath),second=readMarkets(selectedPath);
  const results=Promise.allSettled([first,second]);fail(Error("Kalshi HTTP 429"));
  expect((await results).map(r=>r.status)).toEqual(["rejected","rejected"]);
  expect(get).toHaveBeenCalledTimes(1);
 });
 it("does not attach a new-minute caller to a pre-checkpoint read",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now-200);
  const {readMarkets}=await import("./markets.server");
  let finish!:(value:ReturnType<typeof batch>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(response(btc));
  const first=readMarkets(batchPath);
  vi.setSystemTime(now);
  expect((await readMarkets(selectedPath)).fetchedAt).toBe(now);
  expect(get).toHaveBeenCalledTimes(2);
  finish(batch());await first;
 });
 it("does not wait on a superset already pending for a second",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  let finish!:(value:ReturnType<typeof batch>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(response(btc));
  const first=readMarkets(batchPath);
  vi.setSystemTime(now+1001);
  expect((await readMarkets(selectedPath)).fetchedAt).toBe(now+1001);
  expect(get).toHaveBeenCalledTimes(2);
  finish(batch());await first;
 });
 it("does not return a pending batch if the cooldown begins in the meantime",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now+1);
  const {readMarkets}=await import("./markets.server");
  let finish!:(value:ReturnType<typeof batch>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const first=readMarkets(batchPath),second=readMarkets(selectedPath);
  const results=Promise.allSettled([first,second]);
  assertAvailable.mockImplementation(()=>{throw Error("Kalshi HTTP 429");});
  finish(batch());
  expect((await results).map(r=>r.status)).toEqual(["fulfilled","rejected"]);
  expect(get).toHaveBeenCalledTimes(1);
 });
});

it("does not attach a post-mark exact read to a pending pre-mark request or cache its late receipt",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  const mark=start+12*60_000;
  vi.setSystemTime(mark-100);
  const {readMarkets}=await import("./markets.server");
  let finishOld!:(value:ReturnType<typeof response>)=>void;
  let finishNew!:(value:ReturnType<typeof response>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;}))
    .mockImplementationOnce(()=>new Promise(resolve=>{finishNew=resolve;}));
  const path=`/markets?tickers=${btc}`;
  const original=readMarkets(path);
  vi.setSystemTime(mark);
  const fresh=readMarkets(path);
  const alsoFresh=readMarkets(path);
  expect(get).toHaveBeenCalledTimes(2);
  expect(fresh).toBe(alsoFresh);
  finishNew(response(btc));
  const latest=await fresh;
  vi.setSystemTime(mark+150);
  const staleBody=response(btc);
  staleBody.body.markets[0]!.yes_ask_dollars="0.30";
  finishOld(staleBody);
  await original; // the older caller can observe its own receipt, but not share it
  expect(await readMarkets(path)).toBe(latest);
  expect((await readMarkets(path)).body.markets[0]?.yes_ask_dollars).toBe("0.52");
  expect(get).toHaveBeenCalledTimes(2);
});

it("does not cache a listing which started before a minute boundary and arrived after it",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  const mark=start+12*60_000;
  vi.setSystemTime(mark-50);
  const {readMarkets}=await import("./markets.server");
  let complete!:(value:ReturnType<typeof response>)=>void;
  get.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;})).mockResolvedValueOnce(response(btc));
  const path=listing("KXBTC15M");
  const first=readMarkets(path);
  vi.setSystemTime(mark+100);
  complete(response(btc));
  await first;
  vi.setSystemTime(mark+101);
  expect((await readMarkets(path)).fetchedAt).toBe(mark+101);
  expect(get).toHaveBeenCalledTimes(2);
});

it("uses verified DOGE 7-decimal target, and fails closed on conflicting metadata",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(now);
  const {loadMarkets}=await import("./markets.server");
  const valid=response("KXDOGE15M-WINDOW");
  Object.assign(valid.body.markets[0]!,{
    strike_type:"greater_or_equal",floor_strike:0.046034,
    rules_primary:"If the index is at least the reference, the market resolves to Yes.",
    yes_sub_title:"Target Price: $0.0460346",no_sub_title:"Target price: TBD",
    custom_strike:{strike_type:"greater_or_equal",floor_strike:"0.0460346",round_digits:"7"},
  });
  get.mockImplementation(async (path:string)=>path===listing("KXDOGE15M")?valid:empty);
  const first=await loadMarkets(now,[],"DOGE");
  expect(first.views[0]).toMatchObject({reference:0.0460346,targetReference:{version:1,exact:"0.0460346",decimals:7,source:"CUSTOM_VERIFIED"}});
  vi.setSystemTime(now+2000);
  get.mockImplementation(async (path:string)=>path.includes("KXDOGE15M")?{...valid,body:{markets:[{...valid.body.markets[0],yes_sub_title:"Target Price: $0.0460345"}]}}:empty);
  const next=await loadMarkets(now+2000,[],"DOGE");
  expect(next.views[0]).toMatchObject({reference:null});
  expect(next.views[0]?.targetReference).toBeUndefined();
});
