import { describe, expect, it } from "vitest";
import { settlementProvenanceIssue, type CapturedContract, type FinalContract } from "./settlement-provenance";
const start = "2026-11-27T12:00:00.000Z", end = "2026-11-27T12:15:00.000Z";
const hash = "a".repeat(64);
const capture: CapturedContract = { ticker: "KXBTC15M-TEST", asset: "BTC", rules_sha256: hash, reference: 65000, window_start: start, window_end: end };
const final: FinalContract = { ticker: capture.ticker, asset: capture.asset, rulesHash: hash, strike: 65000, openTime: start, closeTime: end };
describe("settlement capture provenance", () => {
  it("accepts matching evidence and equivalent timestamp offsets", () => {
    expect(settlementProvenanceIssue(capture, final)).toBeNull();
    expect(settlementProvenanceIssue(capture, { ...final, openTime: "2026-11-27T06:00:00-06:00" })).toBeNull();
  });
  it.each([{ ticker: "other" }, { asset: "ETH" }, { rules_sha256: null }, { rules_sha256: "b".repeat(64) },
    { reference: null }, { reference: NaN }, { reference: 65001 }, { window_start: "invalid" }, { window_end: start }])
  ("rejects mismatched capture %#", (bad) => {
    expect(settlementProvenanceIssue({ ...capture, ...bad }, final)).not.toBeNull();
  });
  it.each([{ rulesHash: "" }, { strike: null }, { strike: Infinity }, { closeTime: "2026-11-27T12:16:00Z" }])
  ("rejects invalid or changed finalized evidence %#", (bad) => {
    expect(settlementProvenanceIssue(capture, { ...final, ...bad })).not.toBeNull();
  });
});
