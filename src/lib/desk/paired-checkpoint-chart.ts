import { checkpointForecast, recordedCheckpointKey } from "./checkpoint-scorecard";
import { MARKS } from "./forecast";
import { captureGraceMs } from "./paper-schedule";
import { captureDelayMs, type PublicRecord } from "./public-research";

export type ChartWindow = { ticker: string; start: number; end: number };
const hashPattern = /^[a-f0-9]{64}$/i;
const positive = (n: number | null): n is number => n !== null && Number.isFinite(n) && n > 0;

export function pairedCheckpointChart(
  rows: readonly PublicRecord[],
  asset: string,
  window: ChartWindow,
  now: number,
) {
  const matching = rows.filter(
    (row) =>
      row.asset === asset &&
      row.ticker === window.ticker &&
      Date.parse(row.window_start) === window.start &&
      Date.parse(row.window_end) === window.end &&
      recordedCheckpointKey(row, now) !== null,
  );
  const eligible = matching.filter((row) => {
    const delay = captureDelayMs(row);
    return (
      delay !== null && delay <= captureGraceMs(false) && Date.parse(row.captured_at) < window.end
    );
  });
  const hashes = new Set(
    eligible
      .filter((r) => hashPattern.test(r.rules_sha256 ?? ""))
      .map((r) => r.rules_sha256!.toLowerCase()),
  );
  const hash = hashes.size === 1 ? [...hashes][0] : null;
  const references = new Set(
    eligible
      .filter((r) => hash && r.rules_sha256?.toLowerCase() === hash && positive(r.reference))
      .map((r) => r.reference!),
  );
  const target = references.size === 1 ? [...references][0]! : null;
  const marks = MARKS.map((minute) => {
    const hits = matching.filter((r) => r.minute === minute);
    const row = hits.length === 1 && eligible.includes(hits[0]!) ? hits[0] : undefined;
    const stamp = row ? Date.parse(row.captured_at) : null;
    const spot = row && positive(row.spot) ? row.spot : null;
    const check =
      row && hash && row.rules_sha256?.toLowerCase() === hash ? checkpointForecast(row) : null;
    const midpoint = check?.midpoint ?? null;
    const ask = row && midpoint !== null && positive(row.yes_ask) ? row.yes_ask : null;
    const bid = row && midpoint !== null && positive(row.no_ask) ? 1 - row.no_ask : null;
    const state =
      hits.length > 1
        ? "Duplicate capture"
        : !hits.length
          ? "No saved capture"
          : !row
            ? hits[0]!.missed
              ? "Recorded miss"
              : "No on-time spot capture"
            : !check || check.yes === null
              ? "No matching forecast"
              : midpoint === null
                ? "No matched two-sided quote"
                : "Matched checkpoint";
    return { minute, stamp, spot, probability: check?.yes ?? null, midpoint, ask, bid, state };
  });
  return { marks, target, conflictingRules: hashes.size > 1 };
}
