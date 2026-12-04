import { describe, expect, it } from "vitest";
import { reconnectDelayMs, isUsableStreamTick, streamSilent } from "./stream-recovery";
import type { Tick } from "./normalizeFeed";

const t: Tick = { id:"1",source:"coinbase",symbol:"BTC",side:"buy",price:100,qty:1,eventAt:10_000 };
describe("exchange-stream recovery guards", () => {
  it("backs off failures to 30 seconds rather than resetting on open", () => {
    expect([0,1,2,3,4,5,6,30].map(reconnectDelayMs)).toEqual([1000,2000,4000,8000,16000,30000,30000,30000]);
    expect(reconnectDelayMs(NaN)).toBe(30000);
  });
  it("rejects stale, future, invalid and zero-volume exchange events", () => {
    expect(isUsableStreamTick(t,10_100,4000)).toBe(true);
    for (const candidate of [{...t,eventAt:0},{...t,eventAt:11_000},{...t,eventAt:NaN},{...t,price:0},{...t,qty:-2},{...t,qty:Infinity}]) {
      expect(isUsableStreamTick(candidate,10_100,4000)).toBe(false);
    }
  });
  it("restarts silent subscriptions, not sockets delivering current trades", () => {
    expect(streamSilent(56_001,10_000,null)).toBe(true);
    expect(streamSilent(55_000,10_000,null)).toBe(false);
    expect(streamSilent(70_000,10_000,60_000)).toBe(false);
    expect(streamSilent(110_001,10_000,60_000)).toBe(true);
  });
});
