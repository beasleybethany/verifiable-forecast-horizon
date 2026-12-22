import { checkpointForecast, recordedCheckpointKey } from "./checkpoint-scorecard";
import { fmtCentralTimestamp, fmtUsd } from "./format";
import { PAPER_ENTRY_MINUTE } from "./paper-schedule";
import { recordedPaperPnl, type PublicRecord } from "./public-research";

type WindowAudit = { key: string; ticker: string; end: number; text: string };
const validHash = (value: string | null) => /^[a-f0-9]{64}$/i.test(value ?? "");
const validTicker = (value: string) =>
  /^KX[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(value) && value.length <= 80;
const finalSide = (side: string | null) => side === "YES" || side === "NO";

export function buildWindowAudits(rows: readonly PublicRecord[], now: number): WindowAudit[] {
  if (!Number.isFinite(now)) return [];
  const grouped = new Map<string, PublicRecord[]>();
  for (const row of rows) {
    const end = Date.parse(row.window_end);
    const start = Date.parse(row.window_start);
    if (
      !validTicker(row.ticker) ||
      !/^[A-Z0-9]{2,10}$/.test(row.asset) ||
      !Number.isSafeInteger(start) ||
      end - start !== 900_000 ||
      end > now
    )
      continue;
    const key = JSON.stringify([row.asset, row.ticker, start, end]);
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  }

  const result: WindowAudit[] = [];
  for (const [key, group] of grouped) {
    const { ticker, window_start, window_end } = group[0]!;
    const start = Date.parse(window_start);
    const end = Date.parse(window_end);
    const finalRows = group.filter((row) => {
      const settledAt = Date.parse(row.settled_at ?? "");
      return finalSide(row.official_result) && settledAt >= end && settledAt <= now;
    });
    const official = finalRows[0]?.official_result;
    if (
      !official ||
      group.some((row) => finalSide(row.official_result) && row.official_result !== official)
    )
      continue;
    const hashes = new Set(
      group
        .filter((row) => validHash(row.rules_sha256))
        .map((row) => row.rules_sha256!.toLowerCase()),
    );
    const hash = finalRows.find((row) => validHash(row.rules_sha256))?.rules_sha256?.toLowerCase();
    if (!hash || hashes.size !== 1) continue;

    const calls: string[] = [];
    const canonicalRows = group.filter((row) => recordedCheckpointKey(row, now) !== null);
    for (const minute of [3, 6, 9, 12]) {
      const observed = canonicalRows.filter((row) => row.minute === minute);
      if (observed.length !== 1) {
        if (observed.length > 1) calls.push(`${minute}m: conflicting or duplicate rows; omitted.`);
        continue;
      }
      const row = observed[0]!;
      const check = checkpointForecast(row);
      if (row.rules_sha256?.toLowerCase() !== hash || !check.direction || check.midpoint === null) {
        if (row.missed) calls.push(`${minute}m: recorded miss.`);
        else if (check.direction && row.rules_sha256?.toLowerCase() === hash) {
          calls.push(
            `${minute}m: Horizon ${check.direction}; matched on-time Kalshi quote unavailable.`,
          );
        }
        continue;
      }
      const favorite = check.favorite ?? "tied";
      calls.push(
        `${minute}m: Horizon ${check.direction} (YES ${(check.yes! * 100).toFixed(1)}%); same-checkpoint Kalshi favorite ${favorite} (YES midpoint ${(check.midpoint * 100).toFixed(1)}%).`,
      );
    }

    const positions = group.filter(
      (row) =>
        row.kind === "paper" &&
        row.minute === PAPER_ENTRY_MINUTE &&
        (row.side === "YES" || row.side === "NO") &&
        row.signal === `ENTER ${row.side}`,
    );
    const paper = positions.length === 1 ? positions[0] : undefined;
    const paperCaptured = Date.parse(paper?.captured_at ?? "");
    const paperScheduled = Date.parse(paper?.scheduled_at ?? "");
    const net =
      paper &&
      finalRows.includes(paper) &&
      paper.rules_sha256?.toLowerCase() === hash &&
      paperScheduled === start + PAPER_ENTRY_MINUTE * 60_000 &&
      paperCaptured >= paperScheduled &&
      paperCaptured < end &&
      paperCaptured <= now
        ? recordedPaperPnl(paper)
        : null;
    const pnl =
      net === null
        ? "No matching scored model simulation in the loaded records."
        : `${net < 0 ? "−" : net > 0 ? "+" : ""}${fmtUsd(Math.abs(net), 4)} after recorded costs.`;
    const lines = [
      "Horizon Observatory | Recorded window audit",
      ticker,
      `Closed: ${fmtCentralTimestamp(end)} (${new Date(end).toISOString()})`,
      `Official Kalshi result recorded: ${official}`,
      `Recorded rule SHA-256: ${hash}`,
      ...calls,
      "Horizon model paper P&L: " + pnl,
      "The same-checkpoint favorite is a quote comparison, not the separate market-favorite paper ledger. No real orders.",
    ];
    result.push({ key, ticker, end, text: lines.join("\n") });
  }
  return result.sort((a, b) => b.end - a.end || a.ticker.localeCompare(b.ticker));
}
