import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("Kalshi edge redirect handling", () => {
  it.each([301, 302, 303, 307, 308])("rejects HTTP %i without following Location", async (status) => {
    vi.resetModules();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.redirect).toBe("manual");
      expect(new Headers(init.headers).has("KALSHI-ACCESS-KEY")).toBe(false);
      return new Response(null, { status, headers: { Location: "https://untrusted.invalid/" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { kalshiGet } = await import("./kalshi.server");
    await expect(kalshiGet("/markets")).rejects.toThrow();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
    for (const [url] of fetchMock.mock.calls) expect(url).not.toContain("untrusted.invalid");
  });
  it("accepts a successful public market response in manual mode", async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.redirect).toBe("manual");
      return new Response(JSON.stringify({ markets: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { kalshiGet } = await import("./kalshi.server");
    await expect(kalshiGet("/markets")).resolves.toMatchObject({ body: { markets: [] }, signed: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
