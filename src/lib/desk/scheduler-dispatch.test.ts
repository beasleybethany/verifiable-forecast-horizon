import { describe, expect, it, vi } from "vitest";
import { dispatchScheduledWorker, nextPreciseTarget, resolveWorkerUrl, WORKER_PATH } from "../../../ops/scheduler/worker";

const env = { APP_ORIGIN: "https://independent.example", FORECAST_CRON_SECRET: "synthetic-test-secret" };
const workerUrl = `https://independent.example${WORKER_PATH}`;
const reply = (status: string, http = 200) => new Response(JSON.stringify({ status }), { status: http });

describe("independent scheduler dispatch", () => {
  it("builds the worker URL from an HTTPS independent host", () => {
    expect(resolveWorkerUrl(env)).toBe(workerUrl);
  });

  it("requires an explicit spot receipt and never falls back to the full route", async () => {
    const spot = { ...env, COLLECTOR_MODE: "spot" };
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(reply("ok")).mockResolvedValueOnce(
      Response.json({ status: "ok", scope: "spot" }),
    );
    await expect(dispatchScheduledWorker(spot, request)).rejects.toThrow("did not confirm completion");
    await expect(dispatchScheduledWorker(spot, request)).resolves.toBeUndefined();
    expect(request.mock.calls.map(call=>call[0])).toEqual([workerUrl+"?mode=spot",workerUrl+"?mode=spot"]);
  });

  it("refuses a mistyped mode instead of calling the full worker", async () => {
    const request=vi.fn<typeof fetch>();
    await expect(dispatchScheduledWorker({...env,COLLECTOR_MODE:"spott"}, request)).rejects.toThrow("mode invalid");
    expect(request).not.toHaveBeenCalled();
  });

  it("requires an independent app origin", () => {
    expect(() => resolveWorkerUrl({ ...env, APP_ORIGIN: "" })).toThrow("Scheduler app origin unavailable");
  });

  it.each([
    "http://independent.example",
    "https://user:pass@independent.example",
    "https://independent.example/path",
    "https://independent.example?token=bad",
  ])("rejects an invalid or unsafe app origin: %s", (APP_ORIGIN) => {
    expect(() => resolveWorkerUrl({ ...env, APP_ORIGIN })).toThrow("Scheduler app origin invalid");
  });

  it("posts only to the configured independent endpoint and accepts confirmed completion", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(reply("ok"));
    await expect(dispatchScheduledWorker(env, request)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(workerUrl, expect.objectContaining({
      method: "POST",
      headers: { Authorization: "Bearer synthetic-test-secret", Accept: "application/json" },
      redirect: "manual",
    }));
  });

  it.each([
    { ...env, FORECAST_CRON_SECRET: "bad token" },
    { ...env, FORECAST_CRON_SECRET: "" },
  ])("fails closed without a valid credential", async (badEnv) => {
    const request = vi.fn<typeof fetch>();
    await expect(dispatchScheduledWorker(badEnv, request)).rejects.toThrow("Scheduler credential unavailable or invalid");
    expect(request).not.toHaveBeenCalled();
  });

  it.each([207, 401, 500])("rejects non-success HTTP %s", async (http) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(reply("partial", http));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(`Scheduled worker returned HTTP ${http}`);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps the native Workers fetch bound to its global receiver", async () => {
    const runtimeFetch = vi.fn(function (this: unknown) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(reply("ok"));
    });
    vi.stubGlobal("fetch", runtimeFetch);
    try {
      await expect(dispatchScheduledWorker(env)).resolves.toBeUndefined();
      expect(runtimeFetch).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
  it("does not forward the credential through redirects", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, {
      status: 302, headers: { Location: "https://different.example" },
    }));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(/^Scheduled worker redirect refused$/);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("reports a timeout separately from a network error", async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("internal detail", "AbortError"));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(/^Scheduled worker timed out$/);
  });

  it("distinguishes a busy lease from completion", async () => {
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(reply("busy")))).rejects.toThrow("lease busy");
  });

  it("rejects unexpected or malformed success bodies", async () => {
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(reply("unknown")))).rejects.toThrow("did not confirm completion");
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(new Response("bad")))).rejects.toThrow("invalid JSON");
  });

  it("does not reveal transport error details or retry", async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error("private details"));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(/^Scheduled worker transport failed$/);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it("paper mode targets the explicit paper path and refuses a full or spot receipt", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ status: "ok", scope: "spot" }))
    .mockResolvedValueOnce(Response.json({ status: "ok", scope: "paper" }));
  const paper = { ...env, COLLECTOR_MODE: "paper" };
  await expect(dispatchScheduledWorker(paper, request)).rejects.toThrow("did not confirm completion");
  await expect(dispatchScheduledWorker(paper, request)).resolves.toBeUndefined();
  expect(request.mock.calls.map(call => call[0])).toEqual([workerUrl + "?mode=paper", workerUrl + "?mode=paper"]);
});

it("aims the previous cron at upcoming canonical boundaries, not the paper decision", () => {
  const first = Date.parse("2026-12-21T03:00:00Z");
  for (let minute = 0; minute < 60; minute++) {
    const t = first + minute * 60_000;
    expect(nextPreciseTarget(t + 33_000)).toBe([2, 5, 8, 11].includes(minute % 15) ? t + 60_000 : null);
  }
});

it("sends an explicit target only while precision mode is enabled and accepts only its receipt", async () => {
  const target = Date.parse("2026-12-21T03:03:00Z");
  const req = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ status: "ok", scope: "paper" }))
    .mockResolvedValueOnce(Response.json({ status: "ok", scope: "precise" }));
  const paper = { ...env, COLLECTOR_MODE: "paper" };
  await expect(dispatchScheduledWorker(paper, req, target)).rejects.toThrow("Precise paper mode is off");
  const enabled = { ...paper, PAPER_PRECISE_CAPTURE: "on" };
  await expect(dispatchScheduledWorker(enabled, req, target)).rejects.toThrow("did not confirm completion");
  await expect(dispatchScheduledWorker(enabled, req, target)).resolves.toBeUndefined();
  expect(req.mock.calls.every(([url]) => url === workerUrl + "?mode=precise&target=" + target)).toBe(true);
});
