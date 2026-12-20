import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/desk.functions", () => ({ getDeskState: vi.fn() }));
import { marketPollDelay } from "./useBackendStream";

describe("public market polling", () => {
  it("honors the upstream cooldown rather than retrying every two seconds", () => {
    expect(marketPollDelay(30000)).toBeGreaterThanOrEqual(30000);
    expect(marketPollDelay(90000)).toBeGreaterThanOrEqual(90000);
  });
  it("keeps the normal poll cadence only without a valid cooldown", () => {
    for (const value of [undefined, 0, -1, NaN]) expect(marketPollDelay(value)).toBe(2000);
  });
});
