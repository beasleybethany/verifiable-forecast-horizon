import { expect, it, vi } from "vitest";
import { runInternalTrial, scheduledTrialAllowed } from "../../../ops/market-stream/internal-trial";

const time = 1_800_000_000_000;
const key = "x".repeat(40);
function setup(fetch: (req: Request) => Promise<Response>, now = time) {
  return {
    STREAM: { idFromName: vi.fn(() => null), get: vi.fn(() => ({ fetch })) },
    MARKET_STREAM_PILOT_ENABLED: "on",
    MARKET_STREAM_PILOT_SECRET: key,
    MARKET_STREAM_PILOT_RUN_AT: String(now),
  };
}
it("cannot start from retained cron on any other scheduled or delayed occurrence", async () => {
  const fetch = vi.fn(async () => Response.json({}));
  const env = setup(fetch);
  expect(scheduledTrialAllowed(env, time, time)).toBe(true);
  expect(scheduledTrialAllowed(env, time + 6_323, time + 6_323)).toBe(true);
  expect(scheduledTrialAllowed(env, time + 59_999, time + 59_999)).toBe(true);
  expect(scheduledTrialAllowed(env, time, time + 60_000)).toBe(false);
  expect(scheduledTrialAllowed(env, time - 1, time)).toBe(false);
  expect(scheduledTrialAllowed(env, time + 1, time)).toBe(false);
  expect(scheduledTrialAllowed(env, time / 1000, time)).toBe(true);
  expect(scheduledTrialAllowed(env, time / 1000 + 6, time + 6_323)).toBe(true);
  expect(scheduledTrialAllowed(env, time / 1000 + 60, time + 60_001)).toBe(false);
  expect(scheduledTrialAllowed(env, time / 1000 - 1, time)).toBe(false);
  expect(scheduledTrialAllowed(env, time / 1000 + 1, time)).toBe(false);
  expect(scheduledTrialAllowed(env, time, time + 60_001)).toBe(false);
  expect(scheduledTrialAllowed(env, time + 60_000, time + 60_000)).toBe(false);
  expect(scheduledTrialAllowed({ ...env, MARKET_STREAM_PILOT_ENABLED: "off" }, time, time)).toBe(
    false,
  );
  const report = vi.fn();
  await runInternalTrial(env, time + 86_400_000, { now: () => time + 86_400_000, report });
  expect(fetch).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith({
    kind: "market_stream_pilot",
    stage: "admission_rejected",
    reason: "wrong_occurrence",
    scheduledAt: time + 86_400_000,
    checkedAt: time + 86_400_000,
  });
  expect(JSON.stringify(report.mock.calls)).not.toContain(key);
});
it("uses one private start, ten bounded samples, two coalescing requests per sample, then stops and verifies", async () => {
  let now = time,
    active = false,
    requests = 0;
  const fetch = vi.fn(async (req: Request) => {
    expect(req.url).toMatch(/^https:\/\/pilot.internal\//);
    expect(req.headers.get("Authorization")).toBe("Bearer " + key);
    const path = new URL(req.url).pathname;
    if (path === "/pilot/start") {
      active = true;
      return Response.json({ expiresAt: time + 300_000 });
    }
    if (path === "/pilot/stop") {
      active = false;
      return Response.json({ active });
    }
    if (path === "/pilot/quote") {
      requests++;
      return Response.json({ status: 200, receivedAt: now, retryAfterMs: 0 });
    }
    return Response.json({
      active,
      observedAt: now,
      acceptedEvents: 10,
      rejectedEvents: 0,
      venues: [],
      assets: [],
      quotes: { upstreamRequests: requests, cooldownMs: 0 },
    });
  });
  const report = vi.fn();
  await runInternalTrial(setup(fetch), time, {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    report,
  });
  expect(now).toBe(time + 300_000);
  expect(fetch.mock.calls.filter(([req]) => req.url.endsWith("/pilot/start"))).toHaveLength(1);
  expect(requests).toBe(20);
  expect(report.mock.calls.filter(([r]) => r.stage === "sample")).toHaveLength(10);
  expect(report.mock.calls.at(-1)?.[0]).toMatchObject({
    stage: "stopped",
    active: false,
    stopStatus: 200,
  });
});
it("never stops or interferes with a different active trial if its start is denied", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 409 }));
  const report = vi.fn();
  await runInternalTrial(setup(fetch), time, { now: () => time, report });
  expect(fetch).toHaveBeenCalledOnce();
  expect(report.mock.calls[0]?.[0]).toMatchObject({ stage: "admitted" });
  expect(report.mock.calls[1]?.[0]).toMatchObject({ stage: "not_started", status: 409 });
});
