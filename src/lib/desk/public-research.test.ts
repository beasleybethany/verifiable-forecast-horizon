import { describe, expect, it } from "vitest";
import { projectRecord, projectIncident, projectAudit, auditReceiptDelayMs, checkpointCorrect, paperObservationCorrect, trackRecordCsv, type PublicRecord } from "./public-research";
import { recordedFeedFaultLabel } from "./feed-health";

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


it("projects recorded response classifications, numeric HTTP status and latency but strips all raw provider shape",()=>{
  const projected=projectRecord({...row,gate:"feed",inputs:{pUp:.7,sources:[],responseFailures:{
    coinbase:{code:"HTTP_ERROR",status:429,latencyMs:114,token:"private"},
    kraken:{code:"private code",status:503,latencyMs:120},
    bitstamp:{code:"INVALID_PRICE",status:200,latencyMs:231,payloadShape:{kind:"array",secret:"private"}},
  }}});
  expect(projected.feed_faults).toEqual([
    {venue:"coinbase",required:true,code:"FEED_RESPONSE_UNAVAILABLE",responseFailureCode:"HTTP_ERROR",httpStatus:429,latencyMs:114},
    {venue:"kraken",required:true,code:"FEED_RESPONSE_UNAVAILABLE"},
    {venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE",responseFailureCode:"INVALID_PRICE",httpStatus:200,latencyMs:231},
  ]);
  expect(recordedFeedFaultLabel(projected.feed_faults![2]!)).toContain("INVALID_PRICE (HTTP 200); response attempt 231ms");
  expect(JSON.stringify(projected)).not.toContain("private");
  expect(JSON.stringify(projected)).not.toContain("payloadShape");
  const invalidNumbers=projectRecord({...row,gate:"feed",inputs:{sources:[],responseFailures:{bitstamp:{code:"INVALID_PRICE",status:-1,latencyMs:-1}}}});
  expect(invalidNumbers.feed_faults![2]).toEqual({venue:"bitstamp",required:false,code:"FEED_RESPONSE_UNAVAILABLE",responseFailureCode:"INVALID_PRICE"});
});

it("scores minute-11 paper direction separately without changing canonical accuracy or inventing missing grades",()=>{
  const paper={...row,kind:"paper",minute:11};
  expect(checkpointCorrect(paper)).toBeNull();
  expect(paperObservationCorrect(paper)).toBe(true);
  expect(paperObservationCorrect({...paper,official_direction:"DOWN"})).toBe(false);
  for(const invalid of [{missed:true},{direction:null},{official_direction:null},{official_result:"PENDING"},{minute:12},{kind:"prediction"}]) {
    expect(paperObservationCorrect({...paper,...invalid})).toBeNull();
  }
  expect(checkpointCorrect(row)).toBe(true);
  expect(paperObservationCorrect(row)).toBeNull();
  const [head,canon,correct,wrong,missing]=trackRecordCsv([row,paper,{...paper,official_direction:"DOWN"},{...paper,missed:true}]).split("\n").map(line=>line.split(","));
  const at=head!.indexOf("paper_observation_right"),kind=head!.indexOf("record_kind");
  expect(at).toBeGreaterThan(15);
  expect(canon?.[15]).toBe('"yes"'); expect(canon?.[at]).toBe('""');
  expect(correct?.[kind]).toBe('"paper"'); expect(correct?.[15]).toBe('""'); expect(correct?.[at]).toBe('"yes"');
  expect(wrong?.[at]).toBe('"no"'); expect(missing?.[at]).toBe('""');
});

it("exports only verified captured exact target metadata, never pads legacy targets",()=>{
  const target={version:1,exact:"0.0460346",units:"460346",decimals:7,source:"CUSTOM_VERIFIED",comparator:"greater_or_equal"} as const;
  const legacy=projectRecord({...row,ticker:"KXDOGE15M-LEGACY",asset:"DOGE",reference:0.046034});
  const current=projectRecord({...row,ticker:"KXDOGE15M-EXACT",asset:"DOGE",reference:0.0460346,inputs:{targetReference:target,pUp:.7,private:"do not expose"}});
  expect(legacy.target_reference).toBeUndefined();
  expect(current.target_reference).toEqual(target);
  expect(JSON.stringify(current)).not.toContain("do not expose");
  const csv=trackRecordCsv([legacy,current]).split("\n");
  expect(csv[0]).toContain("reference_exact,reference_precision,reference_source");
  expect(csv[1]).toMatch(/,"","",""$/);
  expect(csv[2]).toMatch(/,"0\.0460346","7","CUSTOM_VERIFIED"$/);
  expect(projectRecord({...current,reference:0.046034,inputs:{targetReference:target}}).target_reference).toBeUndefined();
});
