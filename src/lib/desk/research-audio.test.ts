import { describe, expect, it, vi } from "vitest";
import { playResearchChime } from "./research-audio";

describe("neutral research audio", () => {
  it("fails gracefully when Web Audio is unavailable", async () => {
    vi.stubGlobal("AudioContext", undefined);
    try { expect(await playResearchChime()).toBe(false); } finally { vi.unstubAllGlobals(); }
  });
  it("fails gracefully when audio construction is blocked", async () => {
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("blocked"); } });
    try { expect(await playResearchChime()).toBe(false); } finally { vi.unstubAllGlobals(); }
  });
});
