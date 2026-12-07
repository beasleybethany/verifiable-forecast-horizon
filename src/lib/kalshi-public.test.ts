import { afterEach, describe, expect, it, vi } from "vitest";

describe("public Kalshi transport", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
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
  });
});
