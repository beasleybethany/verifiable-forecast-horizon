import { expect, it } from "vitest";
import { isPreciseCheckpointRequest, paperSchedule } from "./paper-schedule";

it("runs capture only at canonical checkpoints and the minute-11 paper decision; settlement is separate", () => {
  const start = Date.parse("2026-12-21T02:00:00Z");
  for (let i = 0; i < 60; i++) {
    expect(paperSchedule(start + i * 60_000 + 1000)).toEqual({
      capture: [3, 6, 9, 11, 12].includes(i % 15),
      settle: [0, 5, 10].includes(i % 15),
      favorite: i % 15 === 11,
    });
  }
});

it("accepts only real forecast marks in the original capture window", () => {
  const target = Date.parse("2026-12-21T03:18:00Z");
  for (const t of [target, target + 1, target + 5000]) expect(isPreciseCheckpointRequest(target, t)).toBe(true);
  for (const t of [target - 1, target + 5001, target + 33_000]) expect(isPreciseCheckpointRequest(target, t)).toBe(false);
  expect(isPreciseCheckpointRequest(target + 1000, target + 1000)).toBe(false);
  expect(isPreciseCheckpointRequest(target + 8 * 60_000, target + 8 * 60_000)).toBe(false);
});
