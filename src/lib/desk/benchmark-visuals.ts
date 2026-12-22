import { ASSETS } from "./assets";
import { benchmarkSkipLabel, type BenchmarkExportRow } from "./benchmark-readout";
import { EXPANDED_SERIES } from "./expanded-coverage";

const quarter = 15 * 60 * 1000;
const ASSET_IDS = [...ASSETS.map((asset) => asset.id), ...EXPANDED_SERIES.map((row) => row.asset)];
const validClose = (ms: number) => Number.isSafeInteger(ms) && ms >= quarter && ms % quarter === 0;
const isSide = (side: string | null) => side === "YES" || side === "NO";

export const coverageKey = {
  settled: { icon: "✓", label: "Settled simulation" },
  waiting: { icon: "W", label: "Waiting for settlement" },
  cap: { icon: "$", label: "Over paper cap" },
  book: { icon: "B", label: "Incomplete book" },
  unavailable: { icon: "U", label: "Quote unavailable or rate-limited" },
  skipped: { icon: "S", label: "Other recorded skip" },
  incomplete: { icon: "?", label: "Incomplete or conflicting record" },
  absent: { icon: "·", label: "No row in loaded history" },
} as const;
type Coverage = keyof typeof coverageKey;

function score(row: BenchmarkExportRow) {
  const { ask_units: ask, fee_units: fee, pnl_units: pnl } = row;
  if (
    !isSide(row.side) ||
    !isSide(row.official_result) ||
    row.skip_reason ||
    ask === null ||
    !Number.isSafeInteger(ask) ||
    ask <= 0 ||
    ask >= 10_000 ||
    fee === null ||
    !Number.isSafeInteger(fee) ||
    fee < 0 ||
    ask + fee > 10_000 ||
    !Number.isSafeInteger(pnl)
  )
    return null;
  const beforeFee = (row.side === row.official_result ? 10_000 : 0) - ask;
  const afterFee = beforeFee - fee;
  return pnl === afterFee ? { beforeFee, afterFee } : null;
}

function tag(rows: BenchmarkExportRow[] | undefined): Coverage {
  if (!rows?.length) return "absent";
  if (rows.length !== 1) return "incomplete";
  const row = rows[0]!;
  if (
    row.side === null &&
    row.skip_reason &&
    row.official_result === null &&
    row.pnl_units === null
  ) {
    switch (benchmarkSkipLabel(row.skip_reason)) {
      case "Estimated cost over the paper cap":
        return "cap";
      case "Incomplete bid and ask prices":
        return "book";
      case "Kalshi quote unavailable or rate-limited":
        return "unavailable";
      default:
        return "skipped";
    }
  }
  if (
    isSide(row.side) &&
    !row.skip_reason &&
    row.pnl_units === null &&
    row.official_result === null
  )
    return "waiting";
  return score(row) ? "settled" : "incomplete";
}

/** Report actual quarter-hour slots, including interior gaps. Absence is never a feed failure. */
export function makeCoverageGrid(rows: readonly BenchmarkExportRow[], selected: string | null) {
  const assets = selected === null ? ASSET_IDS : ASSET_IDS.filter((id) => id === selected);
  const scoped = new Set<string>(assets);
  const grouped = new Map<string, BenchmarkExportRow[]>();
  let latest = 0;
  for (const row of rows) {
    const end = Date.parse(row.window_end);
    if (!scoped.has(row.asset) || !validClose(end)) continue;
    latest = Math.max(latest, end);
    const key = row.asset + ":" + end;
    const prior = grouped.get(key);
    if (prior) prior.push(row);
    else grouped.set(key, [row]);
  }
  if (!latest) return null;
  const ends = Array.from({ length: 24 }, (_, i) => latest - (23 - i) * quarter);
  return {
    ends,
    assets: assets.map((asset) => ({
      asset,
      states: ends.map((end) => tag(grouped.get(asset + ":" + end))),
    })),
  };
}

/** Only chart when every scored row independently reconciles; group correlated entries by contract close. */
export function makeBenchmarkCurve(rows: readonly BenchmarkExportRow[]) {
  const byClose = new Map<number, { beforeFee: number; afterFee: number }>();
  const seen = new Set<string>();
  let count = 0;
  for (const row of rows) {
    const wasScored =
      isSide(row.side) &&
      isSide(row.official_result) &&
      !row.skip_reason &&
      Number.isSafeInteger(row.pnl_units);
    if (!wasScored) continue;
    const end = Date.parse(row.window_end);
    const key = row.asset + ":" + end;
    const values = score(row);
    if (!values || !validClose(end) || seen.has(key)) return { status: "unreconciled" as const };
    seen.add(key);
    count++;
    const prior = byClose.get(end) ?? { beforeFee: 0, afterFee: 0 };
    byClose.set(end, {
      beforeFee: prior.beforeFee + values.beforeFee,
      afterFee: prior.afterFee + values.afterFee,
    });
  }
  if (byClose.size < 2) return { status: "insufficient" as const };
  let beforeFee = 0,
    afterFee = 0;
  const points = [...byClose]
    .sort(([a], [b]) => a - b)
    .map(([end, totals]) => ({
      end,
      beforeFee: (beforeFee += totals.beforeFee),
      afterFee: (afterFee += totals.afterFee),
    }));
  return { status: "ok" as const, count, fees: beforeFee - afterFee, points };
}
