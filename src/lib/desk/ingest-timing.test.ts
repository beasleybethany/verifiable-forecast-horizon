import { describe, expect, it } from "vitest";
import { createIngestTiming } from "./ingest-timing";

describe("bounded numeric ingestion telemetry", () => {
  it("reports overlapping operations as cumulative elapsed work, not fake wall time", async () => {
    let t = 0;
    const timing = createIngestTiming(() => t);
    let resolveProvider!: () => void;
    const provider = timing.measure("provider", () => new Promise<void>(resolve => { resolveProvider = resolve; }));
    t = 5;
    const database = timing.measure("database", async () => { t = 15; });
    await database;
    expect(timing.snapshot()).toEqual({
      wallMs: 15,
      provider: { calls: 1, inFlight: 1, workMs: 15, maxMs: 15 },
      database: { calls: 1, inFlight: 0, workMs: 10, maxMs: 10 },
      rowPreparation: { calls: 0, inFlight: 0, workMs: 0, maxMs: 0 },
    });
    t = 20;
    resolveProvider();
    await provider;
    timing.measureSync("rowPreparation", () => { t += 3; return { deliberatelyNotRetained: "example" }; });
    expect(timing.snapshot()).toEqual({
      wallMs: 23,
      provider: { calls: 1, inFlight: 0, workMs: 20, maxMs: 20 },
      database: { calls: 1, inFlight: 0, workMs: 10, maxMs: 10 },
      rowPreparation: { calls: 1, inFlight: 0, workMs: 3, maxMs: 3 },
    });
  });

  it("retains attempted operation duration after rejection without storing error text", async () => {
    let t = 0;
    const timing = createIngestTiming(() => t);
    const failure = new Error("sensitive provider body");
    await expect(timing.measure("provider", async () => { t = 9; throw failure; })).rejects.toBe(failure);
    expect(timing.snapshot().provider).toEqual({ calls: 1, inFlight: 0, workMs: 9, maxMs: 9 });
    expect(JSON.stringify(timing.snapshot())).not.toContain(failure.message);
    expect(() => timing.measureSync("rowPreparation", () => { t += 2; throw failure; })).toThrow(failure);
    expect(timing.snapshot().rowPreparation).toEqual({ calls: 1, inFlight: 0, workMs: 2, maxMs: 2 });
  });

  it("bounds pathological clock values and is independent of wall-clock adjustments", () => {
    let t = 100;
    const timing = createIngestTiming(() => t);
    timing.measureSync("database", () => { t = 99; });
    timing.measureSync("database", () => { t = Number.POSITIVE_INFINITY; });
    expect(timing.snapshot().database).toEqual({ calls: 2, inFlight: 0, workMs: 0, maxMs: 0 });
    t = 200;
    timing.measureSync("database", () => { t = 9999999; });
    expect(timing.snapshot()).toMatchObject({ wallMs: 180000, database: { calls: 3, workMs: 180000, maxMs: 180000 } });
  });
});
