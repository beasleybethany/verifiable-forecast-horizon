import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { DeskState } from "@/lib/desk/types";
import { getDeskState, getSelectedDeskState } from "@/lib/desk.functions";
vi.mock("@/lib/desk.functions", () => ({ getDeskState: vi.fn(), getSelectedDeskState: vi.fn() }));
import { isOlderDeskSnapshot, marketPollDelay, useBackendStream } from "./useBackendStream";

describe("public market polling", () => {
  it("honors the upstream cooldown rather than retrying every two seconds", () => {
    expect(marketPollDelay(30000)).toBeGreaterThanOrEqual(30000);
    expect(marketPollDelay(90000)).toBeGreaterThanOrEqual(90000);
  });
  it("keeps the normal poll cadence only without a valid cooldown", () => {
    for (const value of [undefined, 0, -1, NaN]) expect(marketPollDelay(value)).toBe(2000);
  });
});

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
it("commits new quote state and receipt clock in the same render, then expires normally", async () => {
  vi.useFakeTimers();
  const start = 1_800_000_000_000;
  vi.setSystemTime(start);
  let resolve!: (state: DeskState) => void;
  vi.mocked(getDeskState).mockReturnValue(new Promise<DeskState>(r => { resolve = r; }));
  const { result } = renderHook(() => useBackendStream());
  expect(result.current.status).toBe("connecting");
  // Response lands between 250ms clock ticks. At receipt the server-clock
  // projection must be based on receipt time, not the preceding render.
  await act(async () => {
    vi.setSystemTime(start + 100);
    resolve({ serverNow: start + 100, marketCooldownMs: 30000 } as DeskState);
  });
  expect(result.current.lastReceived).toBe(start + 100);
  expect(result.current.now).toBe(start + 150);
  expect(result.current.status).toBe("healthy");
  await act(async () => { vi.advanceTimersByTime(4250); });
  expect(result.current.status).toBe("stale");
  expect(getDeskState).toHaveBeenCalledTimes(1);
});

describe("app-session snapshot ordering", () => {
  const state = (serverNow: number, fetchedAt: number, windowStart=100, ticker="A"): DeskState =>
    ({serverNow, markets:[{asset:"ETH",ticker,windowStart,fetchedAt}]} as DeskState);
  it("rejects older response and same-contract quote timestamps but accepts a newer rollover", () => {
    const prior=state(200,190);
    expect(isOlderDeskSnapshot(null,prior)).toBe(false);
    expect(isOlderDeskSnapshot(prior,state(199,195))).toBe(true);
    expect(isOlderDeskSnapshot(prior,state(201,189))).toBe(true);
    expect(isOlderDeskSnapshot(prior,state(202,200,90,"OLD"))).toBe(true);
    expect(isOlderDeskSnapshot(prior,state(201,190))).toBe(false);
    expect(isOlderDeskSnapshot(prior,state(210,200,200,"NEW"))).toBe(false);
    expect(isOlderDeskSnapshot(prior,{...prior,serverNow:210,markets:[]})).toBe(false);
  });
  it("does not refresh the accepted receipt or quote when an older response arrives",async()=>{
    vi.useFakeTimers();
    const start=1_800_000_000_000;
    vi.setSystemTime(start);
    vi.mocked(getDeskState).mockResolvedValueOnce(state(start,start-10)).mockResolvedValueOnce(state(start-1,start-20));
    const {result}=renderHook(()=>useBackendStream());
    await act(async()=>{await Promise.resolve();});
    expect(result.current.lastReceived).toBe(start);
    await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
    expect(result.current.rejectedSnapshots).toBe(1);
    expect(result.current.lastReceived).toBe(start);
    expect(result.current.state?.serverNow).toBe(start);
  });
});

describe("pausing passive workspace polling", () => {
  it("makes no desk requests until live demand resumes; pauses again without retaining fresh state", async () => {
    vi.useFakeTimers();
    const now = 1_800_000_000_000; vi.setSystemTime(now);
    vi.mocked(getDeskState).mockResolvedValue({serverNow:now,markets:[],marketCooldownMs:30_000} as unknown as DeskState);
    const {result,rerender}=renderHook(({enabled})=>useBackendStream(enabled),{initialProps:{enabled:false}});
    expect(result.current.status).toBe("paused");
    await act(async()=>{await vi.advanceTimersByTimeAsync(2_000);});
    expect(getDeskState).not.toHaveBeenCalled();
    rerender({enabled:true});
    await act(async()=>{await Promise.resolve();});
    expect(getDeskState).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("healthy");
    rerender({enabled:false});
    expect(result.current.state).toBeNull();
    expect(result.current.backendHealthy).toBe(false);
    expect(result.current.status).toBe("paused");
    await act(async()=>{await vi.advanceTimersByTimeAsync(3_000);});
    rerender({enabled:true});
    expect(result.current.status).toBe("connecting");
    await act(async()=>{await vi.advanceTimersByTimeAsync(26_000);});
    expect(getDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(2_000);});
    expect(getDeskState).toHaveBeenCalledTimes(2);
  });
  it("ignores a quote response received after polling is paused", async () => {
    vi.useFakeTimers();
    const now=Date.now();
    let resolve!: (state:DeskState)=>void;
    vi.mocked(getDeskState).mockReturnValue(new Promise<DeskState>(r=>{resolve=r;}));
    const {result,rerender}=renderHook(({enabled})=>useBackendStream(enabled),{initialProps:{enabled:true}});
    rerender({enabled:false});
    await act(async()=>{resolve({serverNow:now,markets:[]} as unknown as DeskState);});
    expect(result.current.status).toBe("paused");
    expect(result.current.state).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(10_000);});
    expect(getDeskState).toHaveBeenCalledTimes(1);
  });
});

it("requests only the chosen asset and does not bypass known cooldown on switching assets", async () => {
  vi.useFakeTimers();
  const now=Date.now();
  vi.mocked(getSelectedDeskState).mockResolvedValue({serverNow:now,markets:[],marketCooldownMs:30_000} as unknown as DeskState);
  const {rerender}=renderHook(({asset}:{asset:"BTC"|"ETH"})=>useBackendStream(true,asset),{initialProps:{asset:"BTC"}});
  await act(async()=>{await Promise.resolve();});
  expect(getSelectedDeskState).toHaveBeenCalledWith({data:{asset:"BTC"}});
  expect(getDeskState).not.toHaveBeenCalled();
  rerender({asset:"ETH"});
  await act(async()=>{await vi.advanceTimersByTimeAsync(29_000);});
  expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(getSelectedDeskState).toHaveBeenLastCalledWith({data:{asset:"ETH"}});
});

it("retains previous round metadata outside the live snapshot when a cooldown returns no markets",async()=>{
  vi.useFakeTimers();
  const now=Date.now();
  const market={asset:"BTC",ticker:"EXAMPLE",windowStart:now-1000,fetchedAt:now};
  vi.mocked(getDeskState).mockResolvedValueOnce({serverNow:now,markets:[market]} as DeskState)
    .mockResolvedValueOnce({serverNow:now+2000,markets:[],marketCooldownMs:12000} as unknown as DeskState);
  const {result,rerender}=renderHook(({enabled})=>useBackendStream(enabled),{initialProps:{enabled:true}});
  await act(async()=>{await Promise.resolve();});
  expect(result.current.lastObservedMarkets.BTC).toEqual(market);
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
  expect(result.current.state?.markets).toEqual([]);
  expect(result.current.lastObservedMarkets.BTC).toEqual(market);
  rerender({enabled:false});
  expect(result.current.lastObservedMarkets).toEqual({});
});

describe("mobile foreground clock recovery", () => {
  it.each(["visibilitychange", "pageshow"])("expires a suspended quote immediately on %s without requesting extra quotes", async (event) => {
    vi.useFakeTimers();
    const start = 1_800_000_000_000;
    vi.setSystemTime(start);
    vi.mocked(getDeskState).mockResolvedValue({serverNow:start,markets:[],marketCooldownMs:30_000} as unknown as DeskState);
    const {result,unmount}=renderHook(()=>useBackendStream());
    await act(async()=>{await Promise.resolve();});
    expect(result.current.status).toBe("healthy");
    // Simulate a suspended Safari tab: actual wall time passes but neither
    // intervals nor poll timers execute.
    vi.setSystemTime(start+10_000);
    expect(result.current.status).toBe("healthy");
    await act(async()=>{
      (event==="visibilitychange"?document:window).dispatchEvent(new Event(event));
    });
    expect(result.current.now).toBe(start+10_000);
    expect(result.current.status).toBe("stale");
    expect(result.current.lastReceived).toBe(start);
    expect(getDeskState).toHaveBeenCalledTimes(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("does not tick the live clock on a paused historical workspace, and still resyncs on foreground or resume", async () => {
  vi.useFakeTimers();
  const start = 1_800_000_000_000;
  vi.setSystemTime(start);
  vi.mocked(getDeskState).mockResolvedValue({serverNow:start+10_000,markets:[],marketCooldownMs:30_000} as unknown as DeskState);
  const {result,rerender}=renderHook(({enabled})=>useBackendStream(enabled),{initialProps:{enabled:false}});
  const pausedClock=result.current.now;
  await act(async()=>{await vi.advanceTimersByTimeAsync(5_000);});
  expect(result.current.now).toBe(pausedClock);
  expect(getDeskState).not.toHaveBeenCalled();
  await act(async()=>{window.dispatchEvent(new Event("pageshow"));});
  expect(result.current.now).toBe(start+5_000);
  await act(async()=>{await vi.advanceTimersByTimeAsync(5_000);});
  expect(result.current.now).toBe(start+5_000);
  rerender({enabled:true});
  await act(async()=>{await Promise.resolve();});
  expect(getDeskState).toHaveBeenCalledTimes(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(250);});
  expect(result.current.now).toBe(start+10_250);
  rerender({enabled:false});
  expect(result.current.status).toBe("paused");
  const stopped=result.current.now;
  await act(async()=>{await vi.advanceTimersByTimeAsync(1_000);});
  expect(result.current.now).toBe(stopped);
});

describe("serializing an abandoned market request", () => {
  const emptyState = (serverNow:number, marketCooldownMs?:number):DeskState => ({
    type:"state",serverNow,kalshiAuth:"not_configured",signedRequests:false,markets:[],guards:{},
    errors:[],...(marketCooldownMs === undefined ? {} : {marketCooldownMs}),latencyMs:0,checkpointsWritten:0,settlementsWritten:0,
  });
  it("does not overlap an unanswered request even across several asset switches", async () => {
    vi.useFakeTimers();
    const start = Date.now();
    let finish!: (state: DeskState) => void;
    vi.mocked(getSelectedDeskState).mockReturnValueOnce(new Promise<DeskState>(r => { finish = r; }))
      .mockResolvedValue(emptyState(start+2_000));
    const {result,rerender} = renderHook(({asset}:{asset:"BTC"|"ETH"|"SOL"}) => useBackendStream(true,asset), {initialProps:{asset:"BTC"}});
    rerender({asset:"ETH"});
    rerender({asset:"SOL"});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{finish(emptyState(start));});
    expect(result.current.state).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(1_999);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(2);
    expect(getSelectedDeskState).toHaveBeenLastCalledWith({data:{asset:"SOL"}});
  });
  it("honors a cooldown received by the old selection without publishing that market",async()=>{
    vi.useFakeTimers();
    const start=Date.now();
    let finish!: (state:DeskState)=>void;
    vi.mocked(getSelectedDeskState).mockReturnValueOnce(new Promise<DeskState>(r=>{finish=r;}))
      .mockResolvedValue(emptyState(start+30_250));
    const {result,rerender}=renderHook(({asset}:{asset:"BTC"|"ETH"})=>useBackendStream(true,asset),{initialProps:{asset:"BTC"}});
    rerender({asset:"ETH"});
    await act(async()=>{finish(emptyState(start, 30_000));});
    expect(result.current.state).toBeNull();
    expect(result.current.lastReceived).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(30_249);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(2);
    expect(getSelectedDeskState).toHaveBeenLastCalledWith({data:{asset:"ETH"}});
  });
  it("keeps the in-flight deadline through pause and resume without publishing paused data",async()=>{
    vi.useFakeTimers();
    const start=Date.now();
    let finish!: (state:DeskState)=>void;
    vi.mocked(getDeskState).mockReturnValueOnce(new Promise<DeskState>(r=>{finish=r;}))
      .mockResolvedValue(emptyState(start+30_250));
    const {result,rerender}=renderHook(({enabled})=>useBackendStream(enabled),{initialProps:{enabled:true}});
    rerender({enabled:false});
    rerender({enabled:true});
    await act(async()=>{finish(emptyState(start, 30_000));});
    expect(result.current.state).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(30_249);});
    expect(getDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(getDeskState).toHaveBeenCalledTimes(2);
  });
  it("backs off after an abandoned transport failure without publishing that error",async()=>{
    vi.useFakeTimers();
    const start=Date.now();
    let fail!: (error:Error)=>void;
    vi.mocked(getSelectedDeskState).mockReturnValueOnce(new Promise<DeskState>((_,reject)=>{fail=reject;}))
      .mockResolvedValue(emptyState(start+1000));
    const {result,rerender}=renderHook(({asset}:{asset:"BTC"|"ETH"})=>useBackendStream(true,asset),{initialProps:{asset:"BTC"}});
    rerender({asset:"ETH"});
    await act(async()=>{fail(new Error("old request failed"));});
    expect(result.current.lastError).toBeNull();
    expect(result.current.lastReceived).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(999);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(2);
    expect(getSelectedDeskState).toHaveBeenLastCalledWith({data:{asset:"ETH"}});
  });
  it("does not start a waiting request after the workspace is unmounted",async()=>{
    vi.useFakeTimers();
    const start=Date.now();
    let finish!: (state:DeskState)=>void;
    vi.mocked(getSelectedDeskState).mockReturnValueOnce(new Promise<DeskState>(r=>{finish=r;}));
    const {rerender,unmount}=renderHook(({asset}:{asset:"BTC"|"ETH"})=>useBackendStream(true,asset),{initialProps:{asset:"BTC"}});
    rerender({asset:"ETH"});
    unmount();
    await act(async()=>{finish(emptyState(start, 30_000));});
    await act(async()=>{await vi.advanceTimersByTimeAsync(40_000);});
    expect(getSelectedDeskState).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

});
