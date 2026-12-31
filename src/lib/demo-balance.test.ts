import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readDemoBalance } from "./kalshi.server";

let pem: string;
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["sign","verify"]);
  const bytes = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  pem = "-----BEGIN PRIVATE KEY-----\n" + btoa(Array.from(bytes, b=>String.fromCharCode(b)).join("")) + "\n-----END PRIVATE KEY-----";
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function demo(){
  vi.stubEnv("KALSHI_DEMO_API_KEY_ID","demo-fixture");
  vi.stubEnv("KALSHI_DEMO_PRIVATE_KEY",pem);
  vi.stubEnv("KALSHI_LIVE_API_KEY_ID","production-fixture");
  vi.stubEnv("KALSHI_LIVE_PRIVATE_KEY","production-fixture");
}
describe("read-only demo balance",()=>{
  it("never falls back to production credentials",async()=>{
    demo();vi.stubEnv("KALSHI_DEMO_PRIVATE_KEY","");
    const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
    expect(await readDemoBalance()).toEqual({status:"not_configured"});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects reuse of production key ID or private key",async()=>{
    demo();const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
    vi.stubEnv("KALSHI_LIVE_API_KEY_ID","demo-fixture");
    expect(await readDemoBalance()).toEqual({status:"unavailable"});
    vi.stubEnv("KALSHI_LIVE_API_KEY_ID","production-fixture");vi.stubEnv("KALSHI_LIVE_PRIVATE_KEY",pem);
    expect(await readDemoBalance()).toEqual({status:"unavailable"});
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses only a fixed demo GET, disallows redirects, projects integer-cent mock values",async()=>{
    demo();
    const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({balance:12345,portfolio_value:100,updated_ts:1700000000,privateField:"discard"})));
    vi.stubGlobal("fetch",fetcher);
    expect(await readDemoBalance()).toEqual({status:"available",balanceCents:12345,portfolioValueCents:100,updatedTimestamp:1700000000});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("https://external-api-read.demo.kalshi.co/trade-api/v2/portfolio/balance",expect.objectContaining({method:"GET",redirect:"manual",cache:"no-store",headers:expect.objectContaining({"KALSHI-ACCESS-KEY":"demo-fixture"})}));
  });
  it.each([301,302,303,307,308])("rejects signed demo redirect HTTP %s without following",async status=>{
    demo();
    const fetcher=vi.fn().mockResolvedValue(new Response(null,{status,headers:{Location:"https://untrusted.invalid/"}}));
    vi.stubGlobal("fetch",fetcher);
    expect(await readDemoBalance()).toEqual({status:"unavailable"});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("https://external-api-read.demo.kalshi.co/trade-api/v2/portfolio/balance",expect.objectContaining({method:"GET",redirect:"manual"}));
  });
  it.each([401,403,429,500])("reports HTTP %s without retry or leaking body",async status=>{
    demo();const fetcher=vi.fn().mockResolvedValue(new Response("private fixture",{status}));vi.stubGlobal("fetch",fetcher);
    expect(await readDemoBalance()).toEqual({status:status===429?"rate_limited":"unavailable"});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid balance evidence instead of displaying zero",async()=>{
    demo();vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({balance:-1,portfolio_value:0,updated_ts:1700000000}))));
    expect(await readDemoBalance()).toEqual({status:"unavailable"});
  });
});
