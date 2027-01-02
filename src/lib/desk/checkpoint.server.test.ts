import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordCheckpoints } from "./checkpoint.server";
import { serverEvidence } from "../spot.server";
import type { Admin } from "./server/admin";
import type { MarketView } from "./types";
import { NO_GUARDS } from "./forecast";

vi.mock("../spot.server", () => ({ serverEvidence: vi.fn() }));

const start = Date.UTC(2026, 10, 27, 12);
const market: MarketView = {
  asset: "BTC", series: "KXBTC15M", ticker: "TEST-CHECKPOINT-LOOKUP",
  title: "Synthetic test", status: "open", windowStart: start,
  windowEnd: start + 900000, reference: 100, yesAsk: 0.5, noAsk: 0.5,
  yesBid: null, noBid: null, yesAskSize: null, volume: null,
  rulesPrimary: "", rulesSha256: "test", yesDirection: "UP",
  mappingVerified: true, verificationNote: "test", settlementIndex: "test",
  settlementAvgSec: 60, sourceUrl: "", fetchedAt: start + 180000,
};

function mockAdmin(result: { data: { ticker: string; minute: number }[] | null; error: { message: string } | null }) {
  const eq = vi.fn().mockResolvedValue(result);
  const inFilter = vi.fn().mockReturnValue({ eq, in: eq });
  const select = vi.fn().mockReturnValue({ in: inFilter });
  const upsert = vi.fn();
  const from = vi.fn().mockReturnValue({ select, upsert });
  return { admin: { from } as unknown as Admin, from, upsert };
}

describe("checkpoint lookup integrity", () => {
  beforeEach(() => vi.clearAllMocks());

  it("aborts on a database error before provider calls or writes", async () => {
    const { admin, from, upsert } = mockAdmin({ data: null, error: { message: "lookup unavailable" } });
    await expect(recordCheckpoints(admin, [market], start + 180000, {})).rejects.toThrow("checkpoint lookup: lookup unavailable");
    expect(from).toHaveBeenCalledTimes(1);
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("does not mistake a missing response for a successful empty lookup", async () => {
    const { admin, upsert } = mockAdmin({ data: null, error: null });
    await expect(recordCheckpoints(admin, [market], start + 180000, {})).rejects.toThrow("checkpoint lookup: missing result");
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("skips a checkpoint already stored by another invocation", async () => {
    const { admin, upsert } = mockAdmin({ data: [{ ticker: market.ticker, minute: 3 }], error: null });
    const result = await recordCheckpoints(admin, [market], start + 180000, {});
    expect(result.written).toBe(0);
    expect(serverEvidence).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
  it("includes an explicit false validation flag on missed checkpoints in the bulk write", async () => {
    const { admin, upsert } = mockAdmin({ data: [], error: null });
    upsert.mockResolvedValue({ error: null });
    const now = start + 186000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      await recordCheckpoints(admin, [{...market,ticker:"TEST-MISSED-VALIDATION"}], now, {});
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(upsert.mock.calls[0]?.[0]).toEqual(expect.arrayContaining([
        expect.objectContaining({ missed: true, signal: "NO SIGNAL", model_validated: false }),
      ]));
      expect(serverEvidence).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });
});

describe("checkpoint quality persistence", () => {
  it.each([false, true])("reports quality-write failure=%s without rewriting stored checkpoints", async (fail) => {
    const due = start + 180000;
    const candidate = { ...market, ticker: "TEST-QUALITY-" + String(fail) };
    vi.mocked(serverEvidence).mockResolvedValueOnce({
      live: { healthy: false, median: null, feedsLive: 0, spreadPct: null, bars: [] },
      quotes: [], failed: ["coinbase", "kraken", "bitstamp"], filled: 0,
      disagreementPct: null, score: 0, observedAt: due, barError: null,
    });
    const lookup = mockAdmin({ data: [], error: null });
    lookup.upsert.mockResolvedValue({ error: null });
    const insert = vi.fn().mockResolvedValue({ error: fail ? { message: "private database diagnostic" } : null });
    const admin = {
      from: vi.fn((table: string) => table === "data_quality" ? { insert } : lookup.from()),
    } as unknown as Admin;
    if (fail) {
      await expect(recordCheckpoints(admin, [candidate], due, {})).rejects.toThrow(/^Checkpoint stored; data-quality diagnostics write failed$/);
    } else {
      await expect(recordCheckpoints(admin, [candidate], due, {})).resolves.toMatchObject({ written: 1, quality: 1 });
    }
    expect(lookup.upsert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
    const next = await recordCheckpoints(admin, [candidate], due, {});
    expect(next.written).toBe(0);
    expect(lookup.upsert).toHaveBeenCalledTimes(1);
  });
});


it("keeps a late automatic paper check separate and never invents an entry", async () => {
  const now = start + 11 * 60000 + 56_000;
  const { admin, upsert } = mockAdmin({ data: [], error: null });
  upsert.mockResolvedValue({ error: null });
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    await recordCheckpoints(admin, [{...market,ticker:"TEST-PAPER-MISSED"}], now, {}, undefined, true);
    const rows = upsert.mock.calls[0]?.[0];
    expect(rows.filter((r: { kind: string }) => r.kind === "paper")).toEqual([
      expect.objectContaining({ minute: 11, missed: true, signal: "NO SIGNAL", model_validated: false }),
    ]);
    expect(rows.every((r: { entry_price?: number }) => r.entry_price == null)).toBe(true);
  } finally {
    clock.mockRestore();
  }
});


it("attempts the paper check at second 33 without treating older canonical marks as on time", async () => {
  const due = start + 11 * 60_000;
  const now = due + 33_000;
  const { admin, upsert } = mockAdmin({ data: [], error: null });
  upsert.mockResolvedValue({ error: null });
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const calls = vi.mocked(serverEvidence).mock.calls.length;
  vi.mocked(serverEvidence).mockRejectedValueOnce(new Error("Synthetic data unavailable"));
  try {
    await recordCheckpoints(admin, [{...market,ticker:"TEST-PAPER-SECOND-33"}], now, {}, undefined, true);
    expect(vi.mocked(serverEvidence).mock.calls).toHaveLength(calls + 1);
    const rows = upsert.mock.calls[0]?.[0];
    expect(rows.some((r: { kind: string; minute: number; signal: string }) => r.kind === "paper" && r.minute === 11 && r.signal === "NO SIGNAL")).toBe(true);
    expect(rows.filter((r: { kind: string }) => r.kind === "prediction").every((r: { missed: boolean }) => r.missed)).toBe(true);
  } finally {
    clock.mockRestore();
  }
});

it("persists each stale trade once with its original timestamp and no disagreement contribution", async () => {
  const due = start + 180000;
  const candidate = { ...market, ticker: "TEST-QUALITY-STALE-RECEIPT" };
  const stale = {source:"kraken", price:99, latencyMs:100, eventAt:due-8000, receivedAt:due-100};
  const fresh = {source:"coinbase", price:100, latencyMs:100, eventAt:due-200, receivedAt:due-100};
  vi.mocked(serverEvidence).mockResolvedValueOnce({
    live:{healthy:false,median:100,feedsLive:1,spreadPct:null,bars:[]},
    quotes:[stale,fresh],failed:["kraken","bitstamp"],responseFailures:{bitstamp:{code:"TIMEOUT"}},filled:0,disagreementPct:null,score:50,observedAt:due,barError:null,
  });
  const lookup=mockAdmin({data:[],error:null});
  lookup.upsert.mockResolvedValue({error:null});
  const insert=vi.fn().mockResolvedValue({error:null});
  const admin={from:vi.fn((table:string)=>table==="data_quality"?{insert}:lookup.from())} as unknown as Admin;
  const result = await recordCheckpoints(admin,[candidate],due,{});
  expect(result.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({fingerprint:"provider:coinbase:BTC",ok:true,message:"coinbase: fresh exchange trade for BTC"}),
    expect.objectContaining({fingerprint:"provider:kraken:BTC",ok:false,message:expect.stringContaining("already old when received"),evidence:expect.objectContaining({event_at_ms:stale.eventAt,received_at_ms:stale.receivedAt,latency_ms:100})}),
    expect.objectContaining({fingerprint:"provider:bitstamp:BTC",ok:false,message:expect.stringContaining("request timed out")}),
  ]));
  expect(insert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({score:50,providers:[
    {...stale,usable:false,devPct:null},
    {...fresh,usable:true,devPct:0},
    {source:"bitstamp",price:null,latencyMs:null,usable:false,devPct:null,responseFailure:{code:"TIMEOUT"}},
  ]})]);
});


it("persists diagnosed INVALID_PRICE evidence without creating a usable quote or changing the feed gate", async () => {
  const due = start + 180000;
  const candidate = { ...market, ticker: "TEST-INVALID-PRICE-EVIDENCE" };
  const failure = {code:"INVALID_PRICE",status:200,latencyMs:231,payloadShape:{kind:"array",knownKeys:[],otherKeyCount:0,itemCount:1}} as const;
  vi.mocked(serverEvidence).mockResolvedValueOnce({
    live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]},
    quotes:[],failed:["coinbase","kraken","bitstamp"],responseFailures:{bitstamp:{...failure,payloadShape:{...failure.payloadShape,knownKeys:[]}}},filled:0,disagreementPct:null,score:0,observedAt:due,barError:null,
  });
  const lookup=mockAdmin({data:[],error:null});
  lookup.upsert.mockResolvedValue({error:null});
  const insert=vi.fn().mockResolvedValue({error:null});
  const admin={from:vi.fn((table:string)=>table==="data_quality"?{insert}:lookup.from())} as unknown as Admin;
  const result = await recordCheckpoints(admin,[candidate],due,{BTC:NO_GUARDS});
  const fault = {venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE",responseFailureCode:"INVALID_PRICE",httpStatus:200,latencyMs:231};
  expect(result.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({fingerprint:"provider:bitstamp:BTC",ok:false,evidence:expect.objectContaining({latency_ms:231,response_failure:failure,faults:[fault]})}),
  ]));
  expect(insert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({providers:expect.arrayContaining([
    {source:"bitstamp",price:null,latencyMs:231,usable:false,devPct:null,responseFailure:failure},
  ])})]);
  expect(lookup.upsert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({
    signal:"NO SIGNAL",gate:"feed",p_up_baseline:null,p_up_calibrated:null,
    inputs:expect.objectContaining({sources:[],responseFailures:{bitstamp:failure},feedFaults:expect.arrayContaining([fault])}),
  })]);
});

it("persists diagnosed NO_RECENT_TRADES evidence without creating a usable quote or changing the feed gate", async () => {
  const due = start + 180000;
  const candidate = { ...market, ticker: "TEST-NO-RECENT-TRADES-EVIDENCE" };
  const failure = {code:"NO_RECENT_TRADES",status:200,latencyMs:231,payloadShape:{kind:"array",knownKeys:[],otherKeyCount:0,itemCount:0}} as const;
  vi.mocked(serverEvidence).mockResolvedValueOnce({
    live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]},
    quotes:[],failed:["coinbase","kraken","bitstamp"],responseFailures:{bitstamp:{...failure,payloadShape:{...failure.payloadShape,knownKeys:[]}}},filled:0,disagreementPct:null,score:0,observedAt:due,barError:null,
  });
  const lookup=mockAdmin({data:[],error:null});
  lookup.upsert.mockResolvedValue({error:null});
  const insert=vi.fn().mockResolvedValue({error:null});
  const admin={from:vi.fn((table:string)=>table==="data_quality"?{insert}:lookup.from())} as unknown as Admin;
  const result = await recordCheckpoints(admin,[candidate],due,{BTC:NO_GUARDS});
  const fault = {venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE",responseFailureCode:"NO_RECENT_TRADES",httpStatus:200,latencyMs:231};
  expect(result.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({fingerprint:"provider:bitstamp:BTC",ok:false,message:expect.stringContaining("no recent trades returned"),evidence:expect.objectContaining({latency_ms:231,response_failure:failure,faults:[fault]})}),
  ]));
  expect(insert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({providers:expect.arrayContaining([
    {source:"bitstamp",price:null,latencyMs:231,usable:false,devPct:null,responseFailure:failure},
  ])})]);
  expect(lookup.upsert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({
    signal:"NO SIGNAL",gate:"feed",p_up_baseline:null,p_up_calibrated:null,
    inputs:expect.objectContaining({sources:[],responseFailures:{bitstamp:failure},feedFaults:expect.arrayContaining([fault])}),
  })]);
});

describe("frozen due marks after durable receipt lookup",()=>{
  it("submits only the genuinely missing mark when an older due mark is already durable",async()=>{
    const candidate={...market,ticker:"TEST-PARTIAL-RECEIPT",fetchedAt:start+360_000};
    const now=start+366_000;
    const {admin,upsert}=mockAdmin({data:[{ticker:candidate.ticker,minute:3}],error:null});
    upsert.mockResolvedValue({error:null});
    const before=vi.mocked(serverEvidence).mock.calls.length;
    const clock=vi.spyOn(Date,"now").mockReturnValue(now);
    try{
      const result=await recordCheckpoints(admin,[candidate],now,{});
      expect(upsert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({minute:6,kind:"prediction",missed:true,signal:"NO SIGNAL"})]);
      expect(result.written).toBe(1);
      expect(vi.mocked(serverEvidence).mock.calls).toHaveLength(before);
    }finally{clock.mockRestore();}
  });
  it("preserves a genuinely missing earlier canonical mark and the separate missed paper observation",async()=>{
    const candidate={...market,ticker:"TEST-PARTIAL-PAPER-RECEIPT"};
    const now=start+11*60_000+56_000;
    const {admin,upsert}=mockAdmin({data:[{ticker:candidate.ticker,minute:3},{ticker:candidate.ticker,minute:6}],error:null});
    upsert.mockResolvedValue({error:null});
    const clock=vi.spyOn(Date,"now").mockReturnValue(now);
    try{
      const result=await recordCheckpoints(admin,[candidate],now,{},undefined,true);
      expect(upsert.mock.calls[0]?.[0]).toEqual([
        expect.objectContaining({minute:9,kind:"prediction",missed:true,signal:"NO SIGNAL"}),
        expect.objectContaining({minute:11,kind:"paper",missed:true,signal:"NO SIGNAL"}),
      ]);
      expect(result.written).toBe(2);
    }finally{clock.mockRestore();}
  });
  it("captures the current mark once, and never adds a mark that became due mid-fetch",async()=>{
    const due=start+6*60_000;
    const candidate={...market,ticker:"TEST-PARTIAL-LATE-EVIDENCE",fetchedAt:due};
    const arrived=start+9*60_000+1000;
    vi.mocked(serverEvidence).mockResolvedValueOnce({
      live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]},
      quotes:[],failed:["coinbase","kraken","bitstamp"],filled:0,disagreementPct:null,score:0,observedAt:arrived,barError:null,
    });
    const lookup=mockAdmin({data:[{ticker:candidate.ticker,minute:3}],error:null});
    lookup.upsert.mockResolvedValue({error:null});
    const insert=vi.fn().mockResolvedValue({error:null});
    const admin={from:vi.fn((table:string)=>table==="data_quality"?{insert}:lookup.from())} as unknown as Admin;
    const before=vi.mocked(serverEvidence).mock.calls.length;
    const result=await recordCheckpoints(admin,[candidate],due,{BTC:NO_GUARDS});
    expect(vi.mocked(serverEvidence).mock.calls).toHaveLength(before+1);
    expect(lookup.upsert.mock.calls[0]?.[0]).toEqual([expect.objectContaining({minute:6,kind:"prediction",missed:true,signal:"NO SIGNAL",captured_at:new Date(arrived).toISOString()})]);
    expect(result.written).toBe(1);
    expect(insert).toHaveBeenCalledOnce();
  });

});
