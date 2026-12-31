import { ASSETS } from "./assets";
import { closedCandles } from "./candle-integrity";
import { buildFeatures, LOOKBACK_BARS, type Bar } from "./features";
import { MARKS } from "./forecast";
import type { Sample } from "./model";

/** Require complete, ordered, unique historical evidence before fitting.
 * A failed page or count mismatch is an unavailable dataset, not a smaller
 * valid sample. Missing provider minutes remain subject to existing feature gates. */
export function completeTrainingRows<T>(
  results: readonly PromiseSettledResult<T[]>[],
  expected: number,
  pageSize: number,
  timestamp: (row: T) => number,
): T[] {
  if (!Number.isSafeInteger(expected) || expected < 0 || !Number.isSafeInteger(pageSize) || pageSize <= 0 ||
      results.length !== Math.ceil(expected / pageSize)) {
    throw new Error("Historical training pagination invalid");
  }
  const rows: T[] = [];
  let last = -Infinity;
  for (const [i, result] of results.entries()) {
    if (result.status !== "fulfilled") throw new Error("Historical training page failed");
    if (result.value.length !== Math.min(pageSize, expected - i * pageSize)) {
      throw new Error("Historical training page count mismatch");
    }
    for (const row of result.value) {
      const t = timestamp(row);
      if (!Number.isSafeInteger(t) || t <= last) throw new Error("Historical training timestamps invalid or duplicated");
      last = t;
      rows.push(row);
    }
  }
  return rows;
}

type TrainingWindow = {
  ticker: string; asset: string; series: string; open_time: string; close_time: string;
  strike: number | null; expiration_value: number | null; result: string | null;
  yes_direction: string | null; rules_sha256: string | null;
};

/** Build only complete real-candle samples matched to a finalized, internally
 * consistent official settlement. Never fill gaps or infer missing labels. */
export function verifiedTrainingSamples(asset: string, windows: readonly TrainingWindow[], candles: Bar[], now: number) {
  const cfg = ASSETS.find(a => a.id === asset && a.kind === "crypto");
  const bars = closedCandles(candles, now);
  const idx = new Map(bars.map((b,i)=>[b.t,i]));
  const samples: Sample[] = [];
  let excluded = 0;
  const closeCounts = new Map<number, number>();
  const tickerCounts = new Map<string, number>();
  for (const w of windows) {
    const close = Date.parse(w.close_time);
    closeCounts.set(close, (closeCounts.get(close) ?? 0) + 1);
    tickerCounts.set(w.ticker, (tickerCounts.get(w.ticker) ?? 0) + 1);
  }
  for (const w of windows) {
    const open = Date.parse(w.open_time), close = Date.parse(w.close_time);
    const strike = w.strike, settlement = w.expiration_value;
    if (!cfg || w.asset !== asset || w.series !== cfg.series || !w.ticker.startsWith(cfg.series+"-") ||
        !Number.isSafeInteger(open) || !Number.isSafeInteger(close) || close-open!==900_000 || close%900_000!==0 || close>now ||
        closeCounts.get(close)!==1 || tickerCounts.get(w.ticker)!==1 ||
        !w.rules_sha256 || !/^[a-f0-9]{64}$/i.test(w.rules_sha256) ||
        strike == null || !Number.isFinite(strike) || strike<=0 || settlement==null || !Number.isFinite(settlement) || settlement<=0 ||
        (w.yes_direction!=="UP" && w.yes_direction!=="DOWN") || (w.result!=="yes" && w.result!=="no") ||
        (w.result==="yes") !== (w.yes_direction==="UP" ? settlement>=strike : settlement<strike)) {
      excluded += MARKS.length; continue;
    }
    const up = settlement >= strike ? 1 : 0;
    for (const m of MARKS) {
      const last = open + m*60_000 - 60_000;
      const i = idx.get(last);
      if (i==null || i+1<LOOKBACK_BARS) { excluded++; continue; }
      const slice = bars.slice(i+1-LOOKBACK_BARS,i+1);
      // buildFeatures also rejects gaps: the actual final bar must be present.
      const fr = buildFeatures({bars:slice,price:slice.at(-1)!.c,strike,remMin:15-m});
      if (!fr.ok) { excluded++; continue; }
      samples.push({key:close,t:open+m*60_000,x:fr.f.x,y:up,baseP:fr.f.baseP,sigma:fr.f.sigma,vol30:fr.f.vol30});
    }
  }
  return {samples,excluded,bars:bars.length};
}
