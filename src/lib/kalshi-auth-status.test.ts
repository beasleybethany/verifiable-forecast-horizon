import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const key = generateKeyPairSync("ed25519").privateKey.export({type:"pkcs8",format:"pem"}).toString();
vi.mock("./desk/trading-env", () => ({
  resolveProductionCredentials: vi.fn(),
}));
import { resolveProductionCredentials } from "./desk/trading-env";

describe("non-blocking Kalshi credential status", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });
  it("does not request a balance when credentials are absent", async () => {
    vi.mocked(resolveProductionCredentials).mockReturnValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const {readKalshiAuthStatus} = await import("./kalshi.server");
    expect(readKalshiAuthStatus()).toBe("not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("returns checking immediately and shares concurrent credential probes without extending freshness", async () => {
    vi.mocked(resolveProductionCredentials).mockReturnValue({keyId:"test-only",pem:key});
    let respond!: (response: Response) => void;
    let started!: () => void;
    const requestStarted = new Promise<void>(resolve => { started=resolve; });
    const pending = new Promise<Response>(resolve => { respond=resolve; });
    const fetchMock = vi.fn().mockImplementationOnce(() => {started();return pending;});
    vi.stubGlobal("fetch", fetchMock);
    const {readKalshiAuthStatus,checkKalshiAuth} = await import("./kalshi.server");
    expect(readKalshiAuthStatus()).toBe("checking");
    const concurrent = Array.from({length:4}, () => checkKalshiAuth());
    await requestStarted;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://external-api-read.kalshi.com/trade-api/v2/portfolio/balance");
    expect(readKalshiAuthStatus()).toBe("checking");
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    respond(new Response(JSON.stringify({balance:123}),{status:200}));
    expect(await Promise.all(concurrent)).toEqual(Array(4).fill("authenticated"));
    expect(readKalshiAuthStatus()).toBe("authenticated");
    vi.advanceTimersByTime(299_999);
    expect(readKalshiAuthStatus()).toBe("authenticated");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    fetchMock.mockResolvedValueOnce(new Response(null,{status:401}));
    expect(readKalshiAuthStatus()).toBe("checking");
    expect(await checkKalshiAuth()).toBe("rejected");
    expect(readKalshiAuthStatus()).toBe("rejected");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(29_999);
    expect(readKalshiAuthStatus()).toBe("rejected");
    vi.advanceTimersByTime(1);
    fetchMock.mockResolvedValueOnce(new Response(null,{status:429}));
    expect(readKalshiAuthStatus()).toBe("checking");
    expect(await checkKalshiAuth()).toBe("rate_limited");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
