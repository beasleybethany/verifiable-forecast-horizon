import { MARKS } from "./forecast";
import { recordedMarketMidpoint } from "./live-calibration";
import { captureGraceMs } from "./paper-schedule";
import { captureDelayMs, checkpointCorrect, type PublicRecord } from "./public-research";

export function recordedCheckpointKey(row: PublicRecord, now: number) {
  const start = Date.parse(row.window_start), end = Date.parse(row.window_end);
  const scheduled = Date.parse(row.scheduled_at), captured = Date.parse(row.captured_at);
  if (row.kind !== "prediction" || !MARKS.some(mark => mark === row.minute) || !row.ticker.trim() ||
      !Number.isFinite(start) || end-start !== 900_000 || scheduled !== start+row.minute*60_000 ||
      !Number.isFinite(captured) || captured < scheduled || captured > now) return null;
  return JSON.stringify([row.asset,row.ticker,start,end,row.minute]);
}

export function checkpointForecast(row: PublicRecord) {
  const direction = !row.missed && (row.direction === "UP" || row.direction === "DOWN") ? row.direction : null;
  const p = row.probability;
  const yes = direction && p !== null && Number.isFinite(p) && p >= 0 && p <= 1 ? p : null;
  const delay = captureDelayMs(row);
  const onTime = delay !== null && delay <= captureGraceMs(false) && Date.parse(row.captured_at) < Date.parse(row.window_end);
  // Quotes are from the same saved record; never substitute the live book or a later snapshot.
  const midpoint = yes !== null && onTime && /^[a-f0-9]{64}$/i.test(row.rules_sha256 ?? "")
    ? recordedMarketMidpoint(row.yes_ask,row.no_ask) : null;
  const favorite = midpoint === null || Math.abs(midpoint-.5)<1e-9 ? null : midpoint>.5 ? "YES" : "NO";
  const correct = checkpointCorrect(row);
  const paired = correct !== null && favorite !== null && Date.parse(row.settled_at ?? "") >= Date.parse(row.window_end);
  return {direction,yes,midpoint,favorite,correct,paired};
}

export function checkpointScorecard(rows: readonly PublicRecord[], now: number) {
  const unique = new Map<string,PublicRecord>();
  for (const row of rows) {
    const key = recordedCheckpointKey(row,now);
    if (key === null) continue;
    const prev = unique.get(key);
    if (!prev || Date.parse(row.captured_at)>Date.parse(prev.captured_at)) unique.set(key,row);
  }
  const counts = MARKS.map(minute => ({
    minute, recorded:0, forecasts:0, missed:0, noForecast:0, graded:0, correct:0, ungraded:0, pairs:0, modelRight:0, marketRight:0,
  }));
  for (const row of unique.values()) {
    const count = counts.find(mark=>mark.minute===row.minute)!;
    const f = checkpointForecast(row);
    count.recorded++;
    if (row.missed) count.missed++;
    else if (!f.direction) count.noForecast++;
    else {
      count.forecasts++;
      if (f.correct === null) count.ungraded++;
      else {count.graded++; if (f.correct) count.correct++;}
      if (f.paired) {
        count.pairs++;
        if (f.correct) count.modelRight++;
        if (f.favorite===row.official_result) count.marketRight++;
      }
    }
  }
  return counts;
}
