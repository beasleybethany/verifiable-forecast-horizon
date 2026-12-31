import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getAdmin: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), limit: vi.fn(), abortSignal: vi.fn(),
}));
vi.mock("./admin", () => ({ getAdmin: db.getAdmin }));

import { DATABASE_HEALTH_TIMEOUT_MS, databaseHealthResponse } from "./health.server";

describe("database-only readiness", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.getAdmin.mockResolvedValue({ from: db.from });
    db.from.mockReturnValue({ select: db.select });
    db.select.mockReturnValue({ eq: db.eq });
    db.eq.mockReturnValue({ limit: db.limit });
    db.limit.mockReturnValue({ abortSignal: db.abortSignal });
    db.abortSignal.mockResolvedValue({ error: null, data: null });
  });
  afterEach(() => vi.useRealTimers());

  it("returns 200 after a bounded HEAD read of the existing singleton, without caching success", async () => {
    const response = await databaseHealthResponse();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
    expect(db.from).toHaveBeenCalledExactlyOnceWith("public_worker_snapshot");
    expect(db.select).toHaveBeenCalledExactlyOnceWith("id", { head: true });
    expect(db.eq).toHaveBeenCalledExactlyOnceWith("id", true);
    expect(db.limit).toHaveBeenCalledExactlyOnceWith(1);
    expect(db.abortSignal.mock.calls[0]?.[0]).toBeInstanceOf(AbortSignal);
    await databaseHealthResponse();
    expect(db.abortSignal).toHaveBeenCalledTimes(2);
  });

  it("returns 503 with a redacted body when the database returns an error", async () => {
    db.abortSignal.mockResolvedValueOnce({ error: { message: "sensitive database details" } });
    const response = await databaseHealthResponse();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "unavailable" });
  });

  it("returns 503 with a redacted body when creating the database client or performing the read throws", async () => {
    db.getAdmin.mockRejectedValueOnce(new Error("sensitive connection details"));
    const first = await databaseHealthResponse();
    expect(first.status).toBe(503);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(await first.json()).toEqual({ status: "unavailable" });
    db.abortSignal.mockRejectedValueOnce(new Error("sensitive transport details"));
    const second = await databaseHealthResponse();
    expect(second.status).toBe(503);
    expect(await second.json()).toEqual({ status: "unavailable" });
  });

  it("aborts and answers 503 at the deadline even when the transport never settles", async () => {
    vi.useFakeTimers();
    db.abortSignal.mockImplementationOnce(() => new Promise(() => {}));
    const pending = databaseHealthResponse();
    await vi.advanceTimersByTimeAsync(DATABASE_HEALTH_TIMEOUT_MS - 1);
    const signal = db.abortSignal.mock.calls[0]?.[0] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;
    expect(DATABASE_HEALTH_TIMEOUT_MS).toBeLessThan(500);
    expect(signal.aborted).toBe(true);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(vi.getTimerCount()).toBe(0);
    expect((await databaseHealthResponse()).status).toBe(200);
  });

  it("coalesces concurrent readiness checks without storing completed results", async () => {
    let finish!: (value: { error: null }) => void;
    db.abortSignal.mockImplementationOnce(() => new Promise<{ error: null }>(resolve => { finish = resolve; }));
    const first = databaseHealthResponse();
    const second = databaseHealthResponse();
    await Promise.resolve();
    await Promise.resolve();
    expect(db.abortSignal).toHaveBeenCalledTimes(1);
    finish({ error: null });
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect((await databaseHealthResponse()).status).toBe(200);
    expect(db.abortSignal).toHaveBeenCalledTimes(2);
  });
});
