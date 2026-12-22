import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { DeskState } from "@/lib/desk/types";
import { getDeskState } from "@/lib/desk.functions";
vi.mock("@/lib/desk.functions", () => ({ getDeskState: vi.fn() }));
import { marketPollDelay, useBackendStream } from "./useBackendStream";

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
