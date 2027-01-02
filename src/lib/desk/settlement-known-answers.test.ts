import { beforeEach, describe, expect, it, vi } from "vitest";
import { isStrikeTie } from "./settlement-tie";
import { settlePending } from "./settle.server";
import { kalshiGet, sha256Hex } from "../kalshi.server";
import type { Admin } from "./server/admin";
import { WorkerStageFailure } from "./worker-task.server";

vi.mock("../kalshi.server", () => ({ kalshiGet: vi.fn(), sha256Hex: vi.fn() }));

const strike = 71.1452;
const ticker = "KXSOL15M-26NOV280100-00";
const now = Date.UTC(2026, 10, 28, 7);
describe("SOL four-decimal settlement known answers", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [71.1452, true], [71.1453, true], [71.1451, true],
    [71.1498, true], [71.1523, true], [71.1381, true],
    [71.1524, false], [71.1380, false],
  ] as const)("classifies %s against the existing relative tie band as %s", (price, expected) => {
    expect(isStrikeTie(price, strike)).toBe(expected);
  });

  it.each([
    [71.1452, "no", "0", "settlement_mismatch"],
    [71.1452, "yes", "0", "settlement_mismatch"],
    [71.1452, "yes", "", "settlement_mismatch"],
    [71.1498, "yes", "1", "settlement_tie"],
    [71.1523, "no", "0", "settlement_tie"],
    [71.1524, "no", "0", "settlement_mismatch"],
    [71.1380, "yes", "1", "settlement_mismatch"],
    [71.1524, "yes", "0", "settlement_mismatch"],
  ] as const)("leaves %s / official %s / payout %s ungraded (%s)", async (price, result, payout, category) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      abortSignal: vi.fn().mockResolvedValue({data:[{ticker}],error:null}),
    };
    const from = vi.fn((table: string) => {
      if (table !== "records") throw new Error("Unexpected write or table: " + table);
      return chain;
    });
    const rpc = vi.fn();
    vi.mocked(kalshiGet).mockResolvedValue({
      body: { markets: [{
        ticker, market_type:"binary", strike_type:"greater_or_equal",
        rules_primary:"If the index is at least the reference, the market resolves to Yes.",
        status:"finalized", result, floor_strike:strike,
        expiration_value:price.toFixed(4), settlement_value_dollars:payout,
      }] },
      url:"https://example.invalid/markets", signed:true,
    } as Awaited<ReturnType<typeof kalshiGet>>);
    const out = await settlePending({from,rpc} as unknown as Admin, now);
    expect(chain.abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(out.settled).toBe(0);
    expect(out.posts).toBe(0);
    expect(out.checks).toHaveLength(1);
    expect(out.checks[0]).toMatchObject({category,ok:false,blocks:category==="settlement_mismatch"});
    if (category === "settlement_mismatch") expect(out.checks[0]?.message).toContain(" inconsistent with settlement value ");
    expect(rpc).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledTimes(2);
  });
});

describe("fresh settlement lane is not blocked by retained old ties",()=>{
  it("grades a verified current result while leaving the old tie untouched in one provider request",async()=>{
    vi.clearAllMocks();
    const close=now-900000,open=close-900000;
    const recentTicker="KXBTC15M-recent",oldTicker="KXBTC15M-old";
    const date=(v:number)=>new Date(v).toISOString(), hash="a".repeat(64);
    const recent={id:"recent",ticker:recentTicker,asset:"BTC",minute:9,window_start:date(open),window_end:date(close),rules_sha256:hash,reference:100,missed:false,signal:"NO SIGNAL",direction:"UP",p_up_baseline:.51};
    const old={id:"old",ticker:oldTicker,asset:"BTC",minute:9,window_end:date(now-7200000)};
    const responses=[{data:[recent],error:null},{data:[{window_end:old.window_end}],error:null},{data:[old],error:null}];
    const from=vi.fn((table:string)=>{
      const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockImplementation(async()=>responses.shift()),not:vi.fn().mockReturnThis(),insert:vi.fn().mockResolvedValue({error:null}),upsert:vi.fn().mockResolvedValue({error:null})};
      if(table==="records"&&!responses.length)chain.limit.mockResolvedValue({data:[],error:null});
      return chain;
    });
    vi.mocked(sha256Hex).mockResolvedValue(hash);
    const market=(ticker:string,expiration_value:number)=>({ticker,market_type:"binary",strike_type:"greater_or_equal",rules_primary:"If the index is at least the reference, the market resolves to Yes.",status:"finalized",result:"yes",floor_strike:100,expiration_value,settlement_value_dollars:"1",open_time:date(open),close_time:date(close)});
    vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[market(oldTicker,100.0001),market(recentTicker,101)]},url:"https://example.invalid/markets",signed:true} as Awaited<ReturnType<typeof kalshiGet>>);
    const rpc=vi.fn().mockResolvedValue({data:1,error:null});
    const out=await settlePending({from,rpc} as unknown as Admin,now);
    expect(kalshiGet).toHaveBeenCalledTimes(1);
    expect(kalshiGet).toHaveBeenCalledWith("/markets?tickers="+recentTicker+","+oldTicker);
    expect(rpc).toHaveBeenCalledWith("apply_settlements",{p:[expect.objectContaining({id:"recent",official_result:"YES",official_direction:"UP"})]});
    expect(out.settled).toBe(1);
    expect(out.checks.some(c=>c.category==="settlement_tie")).toBe(true);
  });
});


describe("exact finalized strike equality", () => {
  beforeEach(() => vi.clearAllMocks());
  const date = (v: number) => new Date(v).toISOString();
  const close = now - 900_000, open = close - 900_000;
  const hash = "b".repeat(64);

  function fixture(asset: string, target: number, options: {
    result?: string;
    payout?: string;
    strikeType?: string;
    rule?: string;
    status?: string;
    captureHash?: string;
    persistenceFailures?: ("oracle_audit" | "kalshi_windows" | "settlement_history" | "education_posts")[];
    receiptReject?: boolean;
    missingHistory?: boolean;
    highConfidence?: boolean;
    expiration?: number;
  } = {}) {
    const ticker = asset === "XRP" ? "KXXRP15M-26DEC310045-45" : `KX${asset}15M-exact`;
    const common = { ticker, asset, window_start: date(open), window_end: date(close), rules_sha256: options.captureHash ?? hash, reference: target, signal: "NO SIGNAL", direction: "UP", model_version: "baseline-gauss" };
    const forecast = { ...common, id: "forecast", minute: 3, missed: false, p_up_baseline: options.highConfidence ? 0.9 : 0.6 };
    const missed = { ...common, id: "missed", minute: 6, missed: true, direction: null, p_up_baseline: null, p_up_calibrated: null };
    const responses = [{ data: [forecast, missed], error: null }, { data: [], error: null }];
    const errorFor = (stage: string) => options.persistenceFailures?.find(f => f === stage)
      ? { code: "23505", message: "private database error detail" } : null;
    const auditInsert = vi.fn().mockImplementation(async () => {
      if (options.receiptReject) throw new Error("private transport detail");
      return { error: errorFor("oracle_audit") };
    });
    const windowsUpsert = vi.fn().mockResolvedValue({ error: errorFor("kalshi_windows") });
    const postsUpsert = vi.fn().mockResolvedValue({ error: errorFor("education_posts") });
    const history = vi.fn().mockResolvedValue({ data: options.missingHistory ? null : [], error: errorFor("settlement_history") });
    const from = vi.fn((table: string) => {
      const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockImplementation(async () => responses.shift()), not: vi.fn().mockReturnThis(), insert: auditInsert, upsert: table === "kalshi_windows" ? windowsUpsert : postsUpsert };
      if (table === "records" && !responses.length) chain.limit.mockImplementation(history);
      return chain;
    });
    const rpc = vi.fn().mockResolvedValue({ data: 2, error: null });
    vi.mocked(sha256Hex).mockResolvedValue(hash);
    vi.mocked(kalshiGet).mockResolvedValue({
      body: { markets: [{
        ticker, market_type: "binary", strike_type: options.strikeType ?? "greater_or_equal",
        rules_primary: options.rule ?? "If the index is at least the reference, the market resolves to Yes.",
        status: options.status ?? "finalized", result: options.result === undefined ? "yes" : options.result,
        floor_strike: target, expiration_value: String(options.expiration ?? target), settlement_value_dollars: options.payout ?? "1.0000",
        open_time: date(open), close_time: date(close),
      }] }, url: "https://example.invalid/markets", signed: true,
    } as Awaited<ReturnType<typeof kalshiGet>>);
    return { admin: { from, rpc } as unknown as Admin, rpc, auditInsert, windowsUpsert, postsUpsert, history };
  }

  it.each([["BTC", 48832.95], ["ETH", 1547.87], ["SOL", 59.2797], ["XRP", 0.7659], ["DOGE", 0.047387]] as const)(
    "grades an inclusive exact tie for %s with genuine finalized YES and leaves capture data untouched", async (asset, target) => {
      const { admin, rpc } = fixture(asset, target);
      const out = await settlePending(admin, now);
      expect(out.settled).toBe(2);
      expect(out.checks.find(c => c.category === "settlement_mismatch")).toMatchObject({ ok: true, message: expect.stringContaining(" consistent with settlement value ") });
      expect(out.checks.filter(c => c.category === "settlement_provenance" && c.ok)).toHaveLength(2);
      expect(out.checks.some(c => c.category === "settlement_tie")).toBe(false);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith("apply_settlements", { p: [
        { id: "forecast", official_result: "YES", official_direction: "UP", settled_at: date(now), net_pnl: null, outcome_class: "Correct UP" },
        { id: "missed", official_result: "YES", official_direction: "UP", settled_at: date(now), net_pnl: null, outcome_class: "Failed Confirmation" },
      ] });
    },
  );

  it.each([{ stages: ["oracle_audit"] }, { stages: ["kalshi_windows"] }, { stages: ["oracle_audit", "kalshi_windows"] }] as const)(
    "records returned receipt errors without re-applying settled rows (%j)", async ({ stages }) => {
      const { admin, rpc, auditInsert, windowsUpsert, history, postsUpsert } = fixture("XRP", 0.7659, { persistenceFailures: [...stages] });
      // Both independent
      // writes must still be observed once even if either reports an error.
      await expect(settlePending(admin, now)).rejects.toMatchObject({
        evidence: { settled: 2, intendedSettlements: 2, posts: null,
          failures: stages.map(stage => ({ stage, code: "23505" })) },
      });
      expect(rpc).toHaveBeenCalledOnce();
      expect(auditInsert).toHaveBeenCalledOnce();
      expect(windowsUpsert).toHaveBeenCalledOnce();
      expect(history).not.toHaveBeenCalled();
      expect(postsUpsert).not.toHaveBeenCalled();
    },
  );

  it("retains a sanitized diagnostic for a rejected receipt promise", async () => {
    const { admin, windowsUpsert } = fixture("XRP", 0.7659, { receiptReject: true });
    const error = await settlePending(admin, now).catch(cause => cause);
    expect(error).toBeInstanceOf(WorkerStageFailure);
    expect(error.evidence).toMatchObject({ settled: 2, posts: null,
      failures: [{ stage: "oracle_audit", code: "NOT_AVAILABLE" }],
      checks: expect.arrayContaining([expect.objectContaining({ category: "settlement_provenance", ok: true })]) });
    expect(error.message).not.toContain("private transport detail");
    expect(windowsUpsert).toHaveBeenCalledOnce();
  });

  it.each([{ persistenceFailures: ["settlement_history"] as const }, { missingHistory: true }])(
    "does not turn unavailable history into a zero-sample education post (%j)", async options => {
      const { admin, rpc, auditInsert, windowsUpsert, postsUpsert } = fixture("XRP", 0.7659, {
        ...options, persistenceFailures: options.persistenceFailures ? [...options.persistenceFailures] : [], highConfidence: true,
      });
      await expect(settlePending(admin, now)).rejects.toMatchObject({
        evidence: { settled: 2, posts: null, failures: [{ stage: "settlement_history", code: options.missingHistory ? "NOT_AVAILABLE" : "23505" }] },
      });
      expect(rpc).toHaveBeenCalledOnce();
      expect(auditInsert).toHaveBeenCalledOnce();
      expect(windowsUpsert).toHaveBeenCalledOnce();
      expect(postsUpsert).not.toHaveBeenCalled();
    },
  );

  it("does not report an unverified education post as persisted", async () => {
    const { admin, rpc, postsUpsert } = fixture("XRP", 0.7659, { persistenceFailures: ["education_posts"], highConfidence: true });
    await expect(settlePending(admin, now)).rejects.toMatchObject({
      message: "Settlement persistence incomplete after apply_settlements: education_posts (23505)",
      evidence: { settled: 2, posts: null, failures: [{ stage: "education_posts", code: "23505" }] },
    });
    expect(rpc).toHaveBeenCalledOnce();
    expect(postsUpsert).toHaveBeenCalledOnce();
  });

  it("retains normal confirmed receipt and education post behavior", async () => {
    const { admin, rpc, auditInsert, windowsUpsert, postsUpsert } = fixture("XRP", 0.7659, { highConfidence: true });
    expect(await settlePending(admin, now)).toMatchObject({ settled: 2, posts: 1 });
    expect(rpc).toHaveBeenCalledOnce();
    expect(auditInsert).toHaveBeenCalledOnce();
    expect(windowsUpsert).toHaveBeenCalledOnce();
    expect(postsUpsert).toHaveBeenCalledOnce();
  });

  it("distinguishes reported finalized outcome from a deliberately withheld near-strike grade", async () => {
    const { admin, rpc, auditInsert, windowsUpsert } = fixture("XRP", 0.7659, {expiration:0.76591});
    const out=await settlePending(admin, now);
    expect(out.settled).toBe(0);
    expect(out.checks.find(c=>c.category==="settlement_tie")).toMatchObject({
      ok:false, blocks:false, message:expect.stringContaining("Kalshi reported YES; Horizon withheld research grading"),
      evidence:{result:"YES",expiration_value:0.76591,strike:0.7659},
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(auditInsert).not.toHaveBeenCalled();
    expect(windowsUpsert).not.toHaveBeenCalled();
  });

  it("accepts exact NO only under a verified strict less-than mapping and corroborating payout", async () => {
    const { admin, rpc } = fixture("XRP", 0.7659, { strikeType: "less", rule: "If the index is below the reference, the market resolves to Yes.", result: "no", payout: "0.0000" });
    const out = await settlePending(admin, now);
    expect(out.settled).toBe(2);
    expect(rpc).toHaveBeenCalledWith("apply_settlements", { p: [expect.objectContaining({ official_result: "NO", official_direction: "UP" }), expect.objectContaining({ official_result: "NO", official_direction: "UP" })] });
  });

  it.each([
    { result: "" },
    { result: "unknown" },
    { status: "active" },
    { rule: "Unverified rule wording." },
    { captureHash: "c".repeat(64) },
    { strikeType: "less", rule: "If the index is below the reference, the market resolves to Yes." },
  ])("does not grade unverified or contradictory exact equality (%j)", async (options) => {
    const { admin, rpc } = fixture("XRP", 0.7659, options);
    const out = await settlePending(admin, now);
    expect(out.settled).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});

it("makes both capped settlement lanes deterministic across equal close times",async()=>{
  vi.clearAllMocks();
  const recentOrder=vi.fn().mockReturnThis(),oldestOrder=vi.fn().mockReturnThis(),historicalOrder=vi.fn().mockReturnThis();
  const historicClose=new Date(now-7200000).toISOString();
  const chain=(order:ReturnType<typeof vi.fn>,data:unknown[])=>({select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),order,limit:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockResolvedValue({data,error:null})});
  const calls=[chain(recentOrder,[{ticker:"KXBTC15M-recent"},{ticker:"KXBTC15M-recent"}]),chain(oldestOrder,[{window_end:historicClose}]),chain(historicalOrder,[{ticker:"KXSOL15M-history"}])];
  const from=vi.fn(()=>calls.shift());
  vi.mocked(kalshiGet).mockResolvedValue({body:{markets:[]},url:"https://example.invalid/markets",signed:false} as Awaited<ReturnType<typeof kalshiGet>>);
  const rpc=vi.fn();
  await settlePending({from,rpc} as unknown as Admin,now);
  expect(recentOrder.mock.calls).toEqual([["window_end",{ascending:false}],["ticker",{ascending:true}],["minute",{ascending:true}],["id",{ascending:true}]]);
  expect(historicalOrder.mock.calls).toEqual([["window_end",{ascending:true}],["ticker",{ascending:true}],["minute",{ascending:true}],["id",{ascending:true}]]);
  expect(kalshiGet).toHaveBeenCalledOnce();
  expect(kalshiGet).toHaveBeenCalledWith("/markets?tickers=KXBTC15M-recent,KXSOL15M-history");
  expect(rpc).not.toHaveBeenCalled();
});
