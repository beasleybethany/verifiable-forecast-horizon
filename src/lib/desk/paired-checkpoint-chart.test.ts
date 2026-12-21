import { expect, it } from "vitest";
import { pairedCheckpointChart } from "./paired-checkpoint-chart";
import type { PublicRecord } from "./public-research";

const start = Date.UTC(2026, 11, 21, 18);
const window = { ticker: "KXBTC15M-FIXTURE", start, end: start + 900000 };
const iso = (ms: number) => new Date(ms).toISOString();
const row = (minute: number, changes: Partial<PublicRecord> = {}): PublicRecord => ({
  id: String(minute),
  asset: "BTC",
  ticker: window.ticker,
  kind: "prediction",
  minute,
  window_start: iso(start),
  window_end: iso(window.end),
  scheduled_at: iso(start + minute * 60000),
  captured_at: iso(start + minute * 60000 + 800),
  settled_at: null,
  official_result: "PENDING",
  official_direction: null,
  missed: false,
  direction: "UP",
  signal: "NO SIGNAL",
  side: null,
  entry_price: null,
  fees: null,
  net_pnl: null,
  probability: 0.72,
  edge: null,
  spot: 101,
  reference: 100,
  rules_sha256: "a".repeat(64),
  model_version: "baseline-gauss",
  inputs: null,
  yes_ask: 0.7,
  no_ask: 0.4,
  ...changes,
});

it("aligns displayed probabilities and quotes to the single actual capture, with gaps", () => {
  const graph = pairedCheckpointChart(
    [row(3), row(9, { yes_ask: null })],
    "BTC",
    window,
    window.end,
  );
  expect(graph.target).toBe(100);
  expect(graph.marks[0]).toMatchObject({
    stamp: start + 180800,
    spot: 101,
    probability: 0.72,
    midpoint: expect.closeTo(0.65, 9),
    ask: 0.7,
    bid: 0.6,
    state: "Matched checkpoint",
  });
  expect(graph.marks[1]).toMatchObject({ state: "No saved capture", stamp: null, midpoint: null });
  expect(graph.marks[2]).toMatchObject({ probability: 0.72, midpoint: null, ask: null, bid: null });
});

it("rejects late, future, duplicate and different-window inputs", () => {
  const graph = pairedCheckpointChart(
    [
      row(3, { captured_at: iso(start + 186000) }),
      row(6),
      row(6),
      row(9, { ticker: "KXBTC15M-OTHER" }),
      row(12),
    ],
    "BTC",
    window,
    start + 700000,
  );
  expect(graph.marks.map((m) => m.state)).toEqual([
    "No on-time spot capture",
    "Duplicate capture",
    "No saved capture",
    "No saved capture",
  ]);
  expect(graph.marks.every((m) => m.stamp === null)).toBe(true);
});

it("withholds target and probability comparisons if rule hashes conflict", () => {
  const graph = pairedCheckpointChart(
    [row(3), row(6, { rules_sha256: "b".repeat(64) })],
    "BTC",
    window,
    window.end,
  );
  expect(graph.conflictingRules).toBe(true);
  expect(graph.target).toBeNull();
  expect(graph.marks[0]).toMatchObject({ spot: 101, probability: null, midpoint: null });
});

it("does not plot a target if verified rows disagree about the strike", () => {
  const graph = pairedCheckpointChart(
    [row(3), row(6, { reference: 102 })],
    "BTC",
    window,
    window.end,
  );
  expect(graph.target).toBeNull();
  expect(graph.marks[1]?.probability).toBe(0.72);
});
