import { describe, expect, it } from "vitest";
import { closingDirection } from "./closing-direction";
describe("closing-direction display", () => {
  it("identifies the more likely outcome and its probability", () => {
    expect(closingDirection(0.75, "HIGH")).toEqual({ direction: "UP", probability: 0.75 });
    expect(closingDirection(0.25, "MEDIUM")).toEqual({ direction: "DOWN", probability: 0.75 });
    expect(closingDirection(0.5, "HIGH")).toEqual({ direction: "NO BIAS", probability: 0.5 });
  });
  it("does not invent a direction for invalid or missing evidence", () => {
    for (const p of [null, undefined, NaN, Infinity, -0.1, 1.1]) {
      expect(closingDirection(p, "HIGH")).toEqual({ direction: "UNAVAILABLE", probability: null });
    }
    for (const quality of ["LOW", undefined, "unknown"]) {
      expect(closingDirection(0.9, quality)).toEqual({ direction: "UNAVAILABLE", probability: null });
    }
  });
});
