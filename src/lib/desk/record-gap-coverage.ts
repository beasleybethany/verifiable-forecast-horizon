// Read-only coverage of the loaded evidence, not a market availability calendar.
import { ASSETS } from "./assets";
import { MARKS } from "./forecast";

const STEP_MS = 15 * 60_000;
export const DESCRIPTIVE_SAMPLE_WARNING_N = 200;
export type GapRecord = {
  asset: string; kind: string; minute: number; window_start: string; window_end: string; missed: boolean;
};

export function recordGapCoverage(rows: readonly GapRecord[], asOf: number, asset: string | null = null) {
  const assets = ASSETS.filter(a => a.kind === "crypto" && (asset === null || a.id === asset));
  const buckets = new Map(assets.map(a => [a.id as string, new Map<number, boolean>()]));
  for (const row of rows) {
    const bucket = buckets.get(row.asset);
    if (!bucket || row.kind !== "prediction" || !MARKS.some(mark => mark === row.minute)) continue;
    const end = Date.parse(row.window_end), start = Date.parse(row.window_start);
    if (!Number.isSafeInteger(end) || end % STEP_MS !== 0 || end > asOf || end - start !== STEP_MS) continue;
    // A window with any saved non-miss record is not a missed-only window.
    bucket.set(end, (bucket.get(end) ?? false) || row.missed === false);
  }
  const summaries = assets.map(({id: asset}) => {
    const bucket = buckets.get(asset)!;
    const times = [...bucket.keys()].sort((a,b) => a-b);
    const first = times[0] ?? null, last = times.at(-1) ?? null;
    const calendarSlots = first === null || last === null ? null : (last-first)/STEP_MS+1;
    return { asset, first, last, calendarSlots, recorded: times.length,
      missedOnly: [...bucket.values()].filter(nonMiss => !nonMiss).length,
      absent: calendarSlots === null ? null : calendarSlots-times.length };
  });
  // Compute the longest all-asset gap only in the common observed interval.
  let globalGap: { first: number; last: number; slots: number } | null = null;
  let commonKnown = false;
  if (summaries.length > 1 && summaries.every(s => s.first !== null && s.last !== null)) {
    const first = Math.max(...summaries.map(s=>s.first!));
    const last = Math.min(...summaries.map(s=>s.last!));
    if (first <= last) {
      commonKnown = true;
      const times = [...new Set([...buckets.values()].flatMap(bucket => [...bucket.keys()].filter(t=>t>=first&&t<=last)))].sort((a,b)=>a-b);
      const endpoints = [first-STEP_MS,...times,last+STEP_MS];
      for (let i=1;i<endpoints.length;i++) {
        const slots = (endpoints[i]!-endpoints[i-1]!)/STEP_MS-1;
        if (slots>0 && (!globalGap || slots>globalGap.slots))
          globalGap={ first:endpoints[i-1]!+STEP_MS, last:endpoints[i]!-STEP_MS, slots };
      }
    }
  }
  return { summaries, commonKnown, globalGap };
}
