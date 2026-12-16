import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "@/server";

describe("preview and production connection policy", () => {
  it("permits only the configured public exchange sockets in addition to backend connections", () => {
    const policy = SECURITY_HEADERS["content-security-policy"];
    expect(policy).toBeDefined();
    const connect = policy!.split("; ").find((rule) => rule.startsWith("connect-src "));
    expect(connect).toContain("wss://ws-feed.exchange.coinbase.com");
    expect(connect).toContain("wss://ws.kraken.com");
    expect(connect).toContain("wss://ws.bitstamp.net");
    expect(connect?.split(/\s+/).slice(1).sort()).toEqual(["\'self\'", "https://*.supabase.co", "wss://*.supabase.co", "wss://ws-feed.exchange.coinbase.com", "wss://ws.kraken.com", "wss://ws.bitstamp.net"].sort());
  });
});
