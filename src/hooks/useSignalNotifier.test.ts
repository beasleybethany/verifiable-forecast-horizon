import { describe, expect, it } from "vitest";
import { isNewEnterSignal } from "./useSignalNotifier";

describe("browser signal notification transitions", () => {
  it("does not notify for the initial snapshot or non-entry states", () => {
    expect(isNewEnterSignal(undefined, "NO SIGNAL")).toBe(false);
    expect(isNewEnterSignal("NO SIGNAL", "NO EDGE")).toBe(false);
  });

  it("notifies once when a ticker enters a new YES or NO signal", () => {
    expect(isNewEnterSignal("NO SIGNAL", "ENTER YES")).toBe(true);
    expect(isNewEnterSignal("NO SIGNAL", "ENTER NO")).toBe(true);
  });

  it("suppresses repeated polling of the same signal but allows a side change", () => {
    expect(isNewEnterSignal("ENTER YES", "ENTER YES")).toBe(false);
    expect(isNewEnterSignal("ENTER YES", "ENTER NO")).toBe(true);
  });
});
