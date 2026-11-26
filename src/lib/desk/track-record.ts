export interface TrackRecordRow {
  ticker: string;
  missed: boolean;
  direction: string | null;
  official_result: string;
  official_direction: string | null;
  net_pnl: number | null;
}

export interface TrackRecordSummary {
  settledCheckpoints: number;
  correctCheckpoints: number;
  checkpointAccuracy: number | null;
  settledWindows: number;
  paperPnl: number;
  paperTrades: number;
}

/**
 * Directional accuracy is checkpoint-level, not a trade win rate.
 * Several checkpoints can belong to one contract window, so windows are
 * counted independently by distinct ticker.
 */
export function summarizeTrackRecord(rows: TrackRecordRow[]): TrackRecordSummary {
  const settled = rows.filter(
    (row) =>
      !row.missed &&
      (row.direction === "UP" || row.direction === "DOWN") &&
      (row.official_result === "YES" || row.official_result === "NO") &&
      (row.official_direction === "UP" || row.official_direction === "DOWN"),
  );
  const correct = settled.filter((row) => row.direction === row.official_direction).length;
  const settledWindows = new Set(
    rows
      .filter(
        (row) =>
          (row.official_result === "YES" || row.official_result === "NO") &&
          (row.official_direction === "UP" || row.official_direction === "DOWN"),
      )
      .map((row) => row.ticker),
  );
  const paperRows = rows.filter((row) => row.net_pnl != null && Number.isFinite(row.net_pnl));

  return {
    settledCheckpoints: settled.length,
    correctCheckpoints: correct,
    checkpointAccuracy: settled.length ? correct / settled.length : null,
    settledWindows: settledWindows.size,
    paperPnl: paperRows.reduce((sum, row) => sum + row.net_pnl!, 0),
    paperTrades: paperRows.length,
  };
}
