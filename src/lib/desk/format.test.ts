import { describe, expect, it } from "vitest";
import { fmtEt, windowPhase } from "./format";

describe("research window phase", () => {
  it("labels the inclusive 3:00 to 5:30 remaining window", () => {
    const end = 900_000;
    const phase = (remaining: number) => windowPhase(0, end, end - remaining * 1000);
    expect(phase(331)).toBe("Active");
    expect(phase(330)).toBe("Target Window 3:00–5:30 left");
    expect(phase(301)).toBe("Target Window 3:00–5:30 left");
    expect(phase(180)).toBe("Target Window 3:00–5:30 left");
    expect(phase(179)).toBe("Active");
  });
});

describe("desk local time formatting", () => {
  it("formats timestamps in Biloxi Central Standard Time during winter", () => {
    expect(fmtEt(Date.UTC(2026, 10, 27, 12, 0))).toContain("6:00 AM");
  });

  it("formats timestamps in Biloxi Central Daylight Time during summer", () => {
    expect(fmtEt(Date.UTC(2026, 6, 1, 12, 0))).toContain("7:00 AM");
  });
});
