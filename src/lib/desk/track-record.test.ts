import { describe, expect, it } from "vitest";
import { summarizeTrackRecord, type TrackRecordRow } from "./track-record";

const row = (overrides: Partial<TrackRecordRow> = {}): TrackRecordRow => ({
  ticker: "KXBTC15M-TEST",
  missed: false,
  direction: "UP",
  official_result: "YES",
  official_direction: "UP",
  net_pnl: null,
  ...overrides,
});

describe("summarizeTrackRecord", () => {
  it("counts checkpoints separately from distinct settled windows", () => {
    const summary = summarizeTrackRecord([
      row({ ticker: "window-a", direction: "UP" }),
      row({ ticker: "window-a", direction: "DOWN" }),
      row({ ticker: "window-b", direction: "UP" }),
    ]);

    expect(summary.settledCheckpoints).toBe(3);
    expect(summary.correctCheckpoints).toBe(2);
    expect(summary.checkpointAccuracy).toBeCloseTo(2 / 3);
    expect(summary.settledWindows).toBe(2);
  });

  it("excludes missed, pending, and directionless checkpoints from accuracy", () => {
    const summary = summarizeTrackRecord([
      row(),
      row({ ticker: "window-b", missed: true }),
      row({ ticker: "window-c", official_result: "PENDING", official_direction: null }),
      row({ ticker: "window-d", direction: null }),
    ]);

    expect(summary.settledCheckpoints).toBe(1);
    expect(summary.correctCheckpoints).toBe(1);
    expect(summary.settledWindows).toBe(1);
  });

  it("counts only rows with recorded paper PnL as paper trades", () => {
    const summary = summarizeTrackRecord([
      row({ net_pnl: 0.12 }),
      row({ ticker: "window-b", net_pnl: -0.04 }),
      row({ ticker: "window-c", net_pnl: null }),
    ]);

    expect(summary.paperTrades).toBe(2);
    expect(summary.paperPnl).toBeCloseTo(0.08);
  });

  it("returns unavailable accuracy when no checkpoint is officially graded", () => {
    const summary = summarizeTrackRecord([row({ official_result: "PENDING", official_direction: null })]);

    expect(summary.checkpointAccuracy).toBeNull();
    expect(summary.settledCheckpoints).toBe(0);
  });
});
