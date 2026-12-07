import { afterEach, describe, expect, it, vi } from "vitest";
import { startResilientSocket, SOCKET_IDLE_MS, reconnectDelay } from "./resilient-socket";
const setup = () => {
  const sockets: { onopen: (()=>void)|null; onmessage: ((event:MessageEvent)=>void)|null; onclose: (()=>void)|null; onerror: (()=>void)|null; close: ReturnType<typeof vi.fn> }[] = [];
  const create = vi.fn(() => {
    const ws = { onopen: null, onmessage: null, onclose: null, onerror: null, close: vi.fn() };
    sockets.push(ws);
    return ws as unknown as WebSocket;
  });
  const onConnection = vi.fn();
  const stop = startResilientSocket({url:"wss://example.test",create,subscribe:vi.fn(),onMessage:vi.fn(),onConnection});
  return {sockets,create,onConnection,stop};
};
describe("persistent feed lifecycle", () => {
  afterEach(()=>vi.useRealTimers());
  it("recovers a silent half-open socket and closes all timers on teardown", () => {
    vi.useFakeTimers();
    const {sockets,create,onConnection,stop} = setup();
    sockets[0]!.onopen?.();
    vi.advanceTimersByTime(SOCKET_IDLE_MS+1000);
    expect(sockets[0]!.close).toHaveBeenCalledOnce();
    expect(onConnection).toHaveBeenCalledWith(false,true);
    vi.advanceTimersByTime(1300);
    expect(create).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(create).toHaveBeenCalledTimes(2);
  });
  it("keeps a responsive connection and avoids duplicate reconnects", () => {
    vi.useFakeTimers();
    const {sockets,create,stop} = setup();
    const first = sockets[0]!;
    first.onopen?.();
    vi.advanceTimersByTime(SOCKET_IDLE_MS-1000);
    first.onmessage?.({} as MessageEvent);
    vi.advanceTimersByTime(SOCKET_IDLE_MS-1000);
    expect(create).toHaveBeenCalledOnce();
    const close = first.onclose;
    first.onerror?.();
    close?.();
    vi.advanceTimersByTime(1300);
    expect(create).toHaveBeenCalledTimes(2);
    stop();
  });
  it("retries failed constructors with bounded backoff", () => {
    vi.useFakeTimers();
    const create = vi.fn(()=>{throw new Error("offline");});
    const stop = startResilientSocket({url:"wss://example.test",create,subscribe:vi.fn(),onMessage:vi.fn(),onConnection:vi.fn()});
    vi.advanceTimersByTime(1300);
    expect(create).toHaveBeenCalledTimes(2);
    expect(reconnectDelay(100,1)).toBe(30000);
    stop();
  });
});
