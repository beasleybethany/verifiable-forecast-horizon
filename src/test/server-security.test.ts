import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS, withSecurityHeaders } from "@/server";

describe("preview and production connection policy", () => {
  it("permits only the configured public exchange sockets in addition to backend connections", () => {
    const policy = SECURITY_HEADERS["content-security-policy"];
    expect(policy).toBeDefined();
    const connect = policy!.split("; ").find((rule) => rule.startsWith("connect-src "));
    expect(connect).toContain("wss://ws-feed.exchange.coinbase.com");
    expect(connect).toContain("wss://ws.kraken.com");
    expect(connect).toContain("wss://ws.bitstamp.net");
    const sources = connect!.split(/\s+/).slice(1);
    expect(sources.filter((source) => source.startsWith("wss:"))).toEqual([
      "wss://*.supabase.co",
      "wss://ws-feed.exchange.coinbase.com",
      "wss://ws.kraken.com",
      "wss://ws.bitstamp.net",
    ]);
  });
});

describe("cache policy for dynamic research responses",()=>{
  it.each([
    ["/", "text/html; charset=utf-8"],
    ["/desk/markets", "text/html"],
    ["/api/health", "application/json"],
    ["/api/public/worker", "application/json"],
    ["/_serverFn/snapshot", "application/json"],
  ])("never stores a dynamic response for %s", (path,type)=>{
    const response=withSecurityHeaders(new Response("test",{headers:{"content-type":type,"cache-control":"public, max-age=600"}}),new Request("https://example.com"+path));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it("preserves existing immutable static asset caching",()=>{
    const response=withSecurityHeaders(new Response("script",{headers:{"content-type":"application/javascript","cache-control":"public, max-age=31536000, immutable"}}),new Request("https://example.com/assets/app.js"));
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });
});
