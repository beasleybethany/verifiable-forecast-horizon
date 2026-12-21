import { describe, expect, it } from "vitest";
import { projectRecord, projectIncident, projectAudit, type PublicRecord } from "./public-research";

const row: PublicRecord = {
  id: "test", asset: "BTC", ticker: "TEST", kind: "prediction", minute: 3,
  window_start: "2026-11-27T12:00:00Z", window_end: "2026-11-27T12:15:00Z", captured_at: "2026-11-27T12:03:00Z",
  scheduled_at: "2026-11-27T12:03:00Z", settled_at: "2026-11-27T12:17:00Z",
  missed: false, direction: "UP", signal: "NO SIGNAL", side: null, entry_price: null,
  fees: null, net_pnl: null, official_result: "YES", official_direction: "UP",
  probability: 0.7, edge: null, yes_ask: 0.5, no_ask: 0.5, spot: 100, reference: 99,
  rules_sha256: "test", model_version: "baseline-gauss", inputs: { pUp: 0.7 },
};
describe("public research projections", () => {
  it("preserves display/export values while stripping internal fields and nested evidence", () => {
    const raw = { ...row, inputs: { pUp: 0.7, sources: [{ token: "test-private" }] }, features: { confidential: true }, reason: "test-private" };
    expect(projectRecord(raw)).toEqual(row);
    expect(JSON.stringify(projectRecord(raw))).not.toContain("test-private");
  });
  it.each([NaN, Infinity, -1, 2, "0.7", null])("rejects invalid probability %s", (pUp) => {
    expect(projectRecord({ ...row, inputs: { pUp } }).inputs).toBeNull();
  });
  it("does not return legacy incident message or source", () => {
    const raw = { id: 1, occurred_at: row.captured_at, source: "private", message: "private" };
    expect(projectIncident(raw)).toEqual({ id: 1, occurred_at: row.captured_at, source: "Research desk", message: "Incident recorded; internal details withheld" });
  });
  it("removes query strings and untrusted settlement URLs", () => {
    const audit = { id: 1, ticker: "TEST", received_at: row.captured_at, result: "YES", rules_sha256: null, source_url: "https://api.elections.kalshi.com/trade-api/v2/markets/TEST?token=private#secret" };
    expect(projectAudit(audit).source_url).toBe("https://api.elections.kalshi.com/trade-api/v2/markets/TEST");
    expect(projectAudit({ ...audit, source_url: "https://example.com/test" }).source_url).toBe("");
    expect(projectAudit({ ...audit, source_url: "https://external-api.kalshi.com/trade-api/v2/markets/TEST?token=private" }).source_url).toBe("https://external-api.kalshi.com/trade-api/v2/markets/TEST");
  });
});

it("maps only known gate values to fixed, safe public explanations", () => {
  expect(projectRecord({ ...row, gate: "validation" }).skip_reason).toMatch(/Model validation/);
  expect(projectRecord({ ...row, gate: "private provider error" }).skip_reason).toBeUndefined();
});
