export interface SettledSignalRow {
  kind: string;
  missed: boolean;
  signal: string;
  side: string | null;
  official_result: string;
  settled_at: string | null;
}

/** Return outcomes for eligible settled ENTER positions, preserving newest-first query order. */
export function settledSignalOutcomes(rows: readonly SettledSignalRow[]): boolean[] {
  return rows.flatMap((row) => {
    if (
      row.kind !== "prediction" ||
      row.missed ||
      row.settled_at == null ||
      (row.official_result !== "YES" && row.official_result !== "NO") ||
      (row.signal !== "ENTER YES" && row.signal !== "ENTER NO") ||
      row.side !== (row.signal === "ENTER YES" ? "YES" : "NO")
    ) return [];
    return [row.side === row.official_result];
  });
}
