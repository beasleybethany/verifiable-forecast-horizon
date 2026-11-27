import { describe, expect, it } from "vitest";
import { fmtEt } from "./format";

describe("desk local time formatting", () => {
  it("formats timestamps in Biloxi Central Standard Time during winter", () => {
    expect(fmtEt(Date.UTC(2026, 10, 27, 12, 0))).toMatch(/6:00\\s?AM/);
  });

  it("formats timestamps in Biloxi Central Daylight Time during summer", () => {
    expect(fmtEt(Date.UTC(2026, 6, 1, 12, 0))).toMatch(/7:00\\s?AM/);
  });
});
