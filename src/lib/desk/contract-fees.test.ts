import { describe, expect, it } from "vitest";
import { verifyContractFeeEvidence, hasVerifiedContractFee, FEE_EVIDENCE_MAX_AGE_MS } from "./contract-fees";

const now = Date.UTC(2026, 10, 27, 12);
const market = { ticker: "SERIES-EVENT-MARKET", event_ticker: "SERIES-EVENT", fee_waiver_expiration_time: null, close_time: new Date(now + 900_000).toISOString() };
const series = { series: { ticker: "SERIES", fee_type: "quadratic", fee_multiplier: 1 } };
const event = { event: { event_ticker: "SERIES-EVENT", series_ticker: "SERIES", fee_type_override: null, fee_multiplier_override: null } };
const changes = { event_fee_changes: [], cursor: "" };
const run = (m = market as Parameters<typeof verifyContractFeeEvidence>[0], s: unknown = series, e: unknown = event, c: unknown = changes) => verifyContractFeeEvidence(m, "SERIES", s, e, c, now);
describe("contract fee evidence", () => {
  it("accepts only fully matched standard fee evidence", () => {
    const evidence = run();
    expect(evidence?.schedule).toBe("standard-quadratic");
    const input = { ticker: market.ticker, windowEnd: Date.parse(market.close_time) };
    expect(hasVerifiedContractFee(evidence, input, now + FEE_EVIDENCE_MAX_AGE_MS)).toBe(true);
    expect(hasVerifiedContractFee(evidence, input, now + FEE_EVIDENCE_MAX_AGE_MS + 1)).toBe(false);
    expect(hasVerifiedContractFee(evidence, input, now - 1)).toBe(false);
    expect(hasVerifiedContractFee(evidence, { ...input, ticker: "OTHER" }, now)).toBe(false);
    expect(hasVerifiedContractFee(evidence, { ...input, windowEnd: input.windowEnd + 1 }, now)).toBe(false);
  });
  it("rejects missing or mismatched series/event evidence and overrides", () => {
    expect(run(market, {})).toBeNull();
    expect(run(market, { series: { ...series.series, fee_multiplier: 0 } })).toBeNull();
    expect(run(market, series, { event: { ...event.event, event_ticker: "OTHER" } })).toBeNull();
    expect(run(market, series, { event: { ...event.event, fee_type_override: "quadratic" } })).toBeNull();
    expect(run(market, series, { event: { ...event.event, fee_multiplier_override: 1 } })).toBeNull();
    expect(run(market, series, { event: { ...event.event, fee_type_override: undefined } })).toBeNull();
  });
  it("rejects incomplete change history, any fee change, active or unknown waiver", () => {
    expect(run(market, series, event, { ...changes, cursor: "next" })).toBeNull();
    expect(run(market, series, event, { ...changes, event_fee_changes: [{}] })).toBeNull();
    expect(run({ ...market, fee_waiver_expiration_time: undefined })).toBeNull();
    expect(run({ ...market, fee_waiver_expiration_time: "invalid" })).toBeNull();
    expect(run({ ...market, fee_waiver_expiration_time: new Date(now + 1).toISOString() })).toBeNull();
    expect(run({ ...market, fee_waiver_expiration_time: new Date(now - 1).toISOString() })).not.toBeNull();
  });
});
