import { expect, it } from "vitest";
import type { PublicRecord } from "./public-research";
import { buildWindowAudits } from "./window-audit";

const hash = "a".repeat(64);
const start = Date.UTC(2026, 11, 21, 18);
const iso = (minute: number) => new Date(start + minute * 60000).toISOString();
const row = (patch: Partial<PublicRecord> = {}): PublicRecord => ({
  id: "redact-me",
  asset: "BTC",
  ticker: "KXBTC15M-TEST-00",
  kind: "prediction",
  minute: 3,
  window_start: iso(0),
  window_end: iso(15),
  scheduled_at: iso(3),
  captured_at: iso(3),
  settled_at: iso(17),
  official_result: "YES",
  official_direction: "UP",
  missed: false,
  direction: "UP",
  signal: "NO SIGNAL",
  side: null,
  entry_price: null,
  fees: null,
  net_pnl: null,
  probability: 0.66,
  edge: null,
  spot: 44512,
  reference: null,
  rules_sha256: hash,
  model_version: "never-share-unbounded-field",
  inputs: { private: "redact-me" },
  yes_ask: 0.7,
  no_ask: 0.32,
  ...patch,
});

it("copies the matched checkpoint favorite and exact loss without including unrelated fields", () => {
  const paper = row({
    kind: "paper",
    minute: 11,
    scheduled_at: iso(11),
    captured_at: iso(11),
    side: "NO",
    signal: "ENTER NO",
    entry_price: 0.3,
    fees: 0.0148,
    net_pnl: -0.3148,
  });
  const [audit] = buildWindowAudits([row(), paper], start + 20 * 60000);
  expect(audit?.text).toContain("Official Kalshi result recorded: YES");
  expect(audit?.text).toContain("same-checkpoint Kalshi favorite YES (YES midpoint 69.0%)");
  expect(audit?.text).toContain("Horizon model paper P&L: −$0.3148");
  expect(audit?.text).toContain(hash);
  expect(audit?.text).not.toMatch(/redact-me|never-share|https:/);
});

it("withholds conflicting settlements and rules instead of choosing one arbitrarily", () => {
  const now = start + 20 * 60000;
  expect(buildWindowAudits([row(), row({ official_result: "NO" })], now)).toEqual([]);
  expect(buildWindowAudits([row(), row({ rules_sha256: "b".repeat(64) })], now)).toEqual([]);
  expect(buildWindowAudits([row({ settled_at: iso(21) })], now)).toEqual([]);
  expect(buildWindowAudits([row({ rules_sha256: null })], now)).toEqual([]);
});

it("does not turn a stale book or duplicate row into a match, or missing P&L into zero", () => {
  const now = start + 20 * 60000;
  const late = row({ captured_at: new Date(start + 186000).toISOString() });
  expect(buildWindowAudits([late], now)[0]?.text).toContain(
    "matched on-time Kalshi quote unavailable",
  );
  expect(buildWindowAudits([row(), row()], now)[0]?.text).toContain("duplicate rows; omitted");
  expect(buildWindowAudits([row()], now)[0]?.text).toContain("No matching scored model simulation");
});
