import { describe, expect, it } from "vitest";
import { summarize, type RecordRow } from "./TrackRecord";

function row(overrides: Record<string, unknown> = {}): RecordRow {
  return {
    id: "record-1",
    ticker: "KXBTC15M-TEST",
    asset: "BTC",
    missed: false,
    direction: "UP",
    official_result: "YES",
    official_direction: "UP",
    net_pnl: null,
    captured_at: "2026-11-26T00:00:00.000Z",
    ...overrides,
  } as unknown as RecordRow;
}

describe("track-record metric integrity", () => {
  it("keeps checkpoint accuracy separate from paper-trade win rate", () => {
    const rows = Array.from({ length: 150 }, (_, i) =>
      row({
        id: `record-${i}`,
        ticker: `KXBTC15M-WINDOW-${i % 65}`,
        direction: i < 117 ? "UP" : "DOWN",
      }),
    );

    const summary = summarize(rows);

    expect(summary.scored).toBe(150);
    expect(summary.right).toBe(117);
    expect(summary.checkpointAccuracy).toBeCloseTo(0.78);
    expect(summary.windows).toBe(65);
    expect(summary.trades).toBe(0);
    expect(summary.tradeWins).toBe(0);
    expect(summary.tradeWinRate).toBeNull();
  });

  it("counts only settled paper trades in paper-trade win rate", () => {
    const summary = summarize([
      row({ id: "win", net_pnl: 0.42 }),
      row({ id: "loss", direction: "DOWN", net_pnl: -0.58 }),
      row({ id: "flat", net_pnl: 0 }),
      row({ id: "pending", official_result: "PENDING", official_direction: null }),
      row({ id: "missed", missed: true }),
    ]);

    expect(summary.scored).toBe(3);
    expect(summary.right).toBe(2);
    expect(summary.trades).toBe(3);
    expect(summary.tradeWins).toBe(1);
    expect(summary.tradeWinRate).toBeCloseTo(1 / 3);
  });
});
