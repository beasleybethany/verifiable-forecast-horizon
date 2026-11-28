import { describe, expect, it } from "vitest";
import { isStrikeTie, STRIKE_TIE_REL_TOL } from "./settlement-tie";

describe("settlement strike tie band", () => {
  it("treats the production DOGE boundary case as a tie", () => {
    // KXDOGE15M-26NOV272330-30: index 0.0576582 vs strike 0.057658, official NO.
    expect(isStrikeTie(0.0576582, 0.057658)).toBe(true);
  });

  it("treats an index exactly on the strike as a tie", () => {
    expect(isStrikeTie(0.057658, 0.057658)).toBe(true);
    expect(isStrikeTie(0, 0)).toBe(true);
  });

  it("does not treat a clear index/strike difference as a tie", () => {
    expect(isStrikeTie(0.058, 0.057658)).toBe(false);
    expect(isStrikeTie(0.0573, 0.057658)).toBe(false);
    expect(isStrikeTie(2.001, 2.0)).toBe(false);
  });

  it("scales the band with the strike size", () => {
    const band = 2.0 * STRIKE_TIE_REL_TOL;
    expect(isStrikeTie(2.0 + band, 2.0)).toBe(true);
    expect(isStrikeTie(2.0 + band * 1.001, 2.0)).toBe(false);
    expect(isStrikeTie(2.0 - band, 2.0)).toBe(true);
    expect(isStrikeTie(2.0 - band * 1.001, 2.0)).toBe(false);
  });

  it("is never a tie when either value is missing or unusable", () => {
    expect(isStrikeTie(null, 0.057658)).toBe(false);
    expect(isStrikeTie(0.0576582, null)).toBe(false);
    expect(isStrikeTie(null, null)).toBe(false);
    expect(isStrikeTie(Number.NaN, 0.057658)).toBe(false);
    expect(isStrikeTie(Number.POSITIVE_INFINITY, 0.057658)).toBe(false);
  });

  it("rejects an unusable tolerance instead of widening the band", () => {
    expect(isStrikeTie(0.058, 0.057658, Number.NaN)).toBe(false);
    expect(isStrikeTie(0.058, 0.057658, -1)).toBe(false);
  });
});
