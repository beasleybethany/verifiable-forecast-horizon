import { expect, it } from "vitest";
import { paperSchedule } from "./paper-schedule";

it("runs capture only at canonical checkpoints and the minute-11 paper decision; settlement is separate", () => {
  const start = Date.parse("2026-12-21T02:00:00Z");
  for (let i = 0; i < 60; i++) {
    expect(paperSchedule(start + i * 60_000 + 1000)).toEqual({
      capture: [3, 6, 9, 11, 12].includes(i % 15),
      settle: [0, 5, 10].includes(i % 15),
    });
  }
});
