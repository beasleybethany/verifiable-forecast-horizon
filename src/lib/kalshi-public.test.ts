import { afterEach, describe, expect, it, vi } from "vitest";

describe("public Kalshi transport", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });
  it("recovers once on the official compatible production host without credentials", async () => {
    const mock = vi.fn().mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(new Response(JSON.stringify({markets:[]}),{status:200}));
    vi.stubGlobal("fetch", mock);
    const {kalshiGet} = await import("./kalshi.server");
    const result=await kalshiGet("/markets?status=open");
    expect(result.signed).toBe(false);
    expect(result.url).toContain("api.elections.kalshi.com");
    expect(mock).toHaveBeenCalledTimes(2);
    for (const [,options] of mock.mock.calls) expect(options.headers).toEqual({Accept:"application/json"});
  });
  it("does not retry a provider rate-limit response on another host", async () => {
    const mock = vi.fn().mockResolvedValue(new Response("",{status:429}));
    vi.stubGlobal("fetch",mock);
    const {kalshiGet}=await import("./kalshi.server");
    await expect(kalshiGet("/markets")).rejects.toMatchObject({status:429});
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]?.[0]).toBe("https://external-api-read.kalshi.com/trade-api/v2/markets");
  });
  it("coalesces the first connectivity probe when both hosts are unreachable, then retries after backoff", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const mock = vi.fn().mockRejectedValue(new TypeError("private provider details"));
    vi.stubGlobal("fetch",mock);
    const {kalshiGet}=await import("./kalshi.server");
    const result = await Promise.allSettled(Array.from({length:8},(_,i)=>kalshiGet("/markets?series_ticker=TEST"+i)));
    expect(result.every(r=>r.status==="rejected")).toBe(true);
    expect(mock).toHaveBeenCalledTimes(2);
    const first = result[0];
    if (first?.status === "rejected") {
      expect(first.reason.message).toContain("primary: transport");
      expect(first.reason.message).not.toContain("private provider details");
    }
    await expect(kalshiGet("/markets")).rejects.toMatchObject({status:-1});
    expect(mock).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(15_001);
    mock.mockResolvedValueOnce(new Response(JSON.stringify({markets:[]}),{status:200}));
    await expect(kalshiGet("/markets")).resolves.toMatchObject({signed:false});
    expect(mock).toHaveBeenCalledTimes(3);
  });
  it("honors public Retry-After for all paths and never falls back during the cooldown",async()=>{
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const mock=vi.fn().mockResolvedValueOnce(new Response("",{status:429,headers:{"Retry-After":"120"}}));
    vi.stubGlobal("fetch",mock);
    const {kalshiGet,kalshiPublicCooldownMs}=await import("./kalshi.server");
    await expect(kalshiGet("/markets")).rejects.toMatchObject({status:429});
    expect(kalshiPublicCooldownMs()).toBe(120_000);
    vi.advanceTimersByTime(119_999);
    expect(kalshiPublicCooldownMs()).toBe(1);
    await expect(kalshiGet("/markets?series_ticker=TEST")).rejects.toMatchObject({status:429});
    expect(mock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    expect(kalshiPublicCooldownMs()).toBe(0);
    mock.mockResolvedValueOnce(new Response(JSON.stringify({markets:[]}),{status:200}));
    await expect(kalshiGet("/markets")).resolves.toMatchObject({signed:false});
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it.each([429, -1])("blocks completed market cache hits during real public backoff (%s)", async status => {
    vi.useFakeTimers();
    const now = 1_800_000_000_000;
    vi.setSystemTime(now);
    const listing = () => new Response(JSON.stringify({ markets: [{
      ticker: "TEST", status: "open", open_time: new Date(now - 600_000).toISOString(),
      close_time: new Date(now + 300_000).toISOString(),
    }] }), { status: 200 });
    const mock = vi.fn().mockResolvedValueOnce(listing());
    if (status === 429) mock.mockResolvedValueOnce(new Response("", { status: 429 }));
    else mock.mockRejectedValueOnce(new TypeError("network")).mockRejectedValueOnce(new TypeError("network"));
    vi.stubGlobal("fetch", mock);
    const { readMarkets } = await import("./desk/markets.server");
    const path = "/markets?tickers=TEST";
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: now });
    vi.advanceTimersByTime(200);
    await expect(readMarkets("/markets?tickers=OTHER")).rejects.toMatchObject({status});
    await expect(readMarkets(path)).rejects.toMatchObject({status});
    expect(mock).toHaveBeenCalledTimes(status === 429 ? 2 : 3);
    vi.advanceTimersByTime(status === 429 ? 30_001 : 15_001);
    mock.mockResolvedValueOnce(listing());
    expect(await readMarkets(path)).toMatchObject({ fetchedAt: Date.now() });
    expect(mock).toHaveBeenCalledTimes(status === 429 ? 3 : 4);
  });

  it("does not leave later requests hanging if the original probe invocation is interrupted", async()=>{
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const mock=vi.fn().mockImplementationOnce(()=>new Promise(()=>{}))
      .mockResolvedValueOnce(new Response(JSON.stringify({markets:[]}),{status:200}));
    vi.stubGlobal("fetch",mock);
    const {kalshiGet}=await import("./kalshi.server");
    void kalshiGet("/markets?series_ticker=FIRST");
    const second=kalshiGet("/markets?series_ticker=SECOND");
    const checked=expect(second).rejects.toMatchObject({status:-1,message:"Kalshi connectivity probe expired"});
    await vi.advanceTimersByTimeAsync(10_001);
    await checked;
    await expect(kalshiGet("/markets")).resolves.toMatchObject({signed:false});
    expect(mock).toHaveBeenCalledTimes(2);
  });
});
