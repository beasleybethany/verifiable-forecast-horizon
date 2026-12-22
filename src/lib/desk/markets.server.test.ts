import { afterEach, describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("../kalshi.server", () => ({ kalshiGet: get, sha256Hex: vi.fn(async () => "rules-hash") }));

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
  vi.useRealTimers();
  vi.resetModules();
});

describe("current Kalshi market reads", () => {
  it("shares overlapping desk/worker requests, but never reuses a completed quote", async () => {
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
