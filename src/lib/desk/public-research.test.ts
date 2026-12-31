import { describe, expect, it } from "vitest";
import { projectRecord, projectIncident, projectAudit, auditReceiptDelayMs, type PublicRecord } from "./public-research";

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
    expect(projectAudit({ ...audit, source_url: "https://external-api-read.kalshi.com/trade-api/v2/markets/TEST?token=private" }).source_url).toBe("https://external-api-read.kalshi.com/trade-api/v2/markets/TEST");
    expect(projectAudit({ ...audit, source_url: "https://external-api-read.kalshi.com.attacker.example/trade-api/v2/markets/TEST" }).source_url).toBe("");
  });
});

it("maps only known gate values to fixed, safe public explanations", () => {
  expect(projectRecord({ ...row, gate: "validation" }).skip_reason).toMatch(/Model validation/);
  expect(projectRecord({ ...row, gate: "private provider error" }).skip_reason).toBeUndefined();
});

it("projects only allowlisted venue failure codes from actual saved source evidence",()=>{
  const now=Date.parse(row.captured_at);
  const projected=projectRecord({...row,gate:"feed",inputs:{pUp:.7,sources:[
    {source:"coinbase",price:1,eventAt:now-8000,receivedAt:now,latencyMs:10,token:"private"},
    {source:"kraken",price:1,eventAt:now-100,receivedAt:now,latencyMs:10}
  ]}});
  expect(projected.feed_faults).toEqual([{venue:"coinbase",required:true,code:"FEED_STALE",ageMs:8000,ageAtReceiptMs:8000},{venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE"}]);
  expect(JSON.stringify(projected)).not.toContain("private");
  expect(projectRecord({...row,gate:"feed"}).feed_faults).toBeUndefined();
  expect(projectRecord({...row,gate:"missed",missed:true}).feed_faults).toBeUndefined();
});

it("projects only verified finalized market close and never returns raw audit response", () => {
  const row = { id: 1, ticker: "KXETH15M-EXACT", received_at: "2026-12-22T04:20:33Z", result: "YES", rules_sha256: "test", source_url: "https://external-api.kalshi.com/trade-api/v2/markets/EXACT" };
  const response = { ticker: row.ticker, market_type: "binary", status: "finalized", result: "yes", open_time: "2026-12-22T04:00:00Z", close_time: "2026-12-22T04:15:00Z", private_value: "should-not-leak" };
  const projected = projectAudit({ ...row, response });
  expect(projected.close_at).toBe("2026-12-22T04:15:00.000Z");
  expect(auditReceiptDelayMs(projected)).toBe(333000);
  expect(JSON.stringify(projected)).not.toContain("should-not-leak");
  for (const patch of [{ ticker: "OTHER" }, { result: "no" }, { status: "open" }, { close_time: "bad" }, { close_time: "2026-12-22T04:10:00Z" }]) {
    const invalid = projectAudit({ ...row, response: { ...response, ...patch } });
    expect(invalid.close_at).toBeUndefined();
    expect(auditReceiptDelayMs(invalid)).toBeNull();
  }
  expect(projectAudit({ ...row, received_at: "2026-12-22T04:10:00Z", response }).close_at).toBeUndefined();
});
