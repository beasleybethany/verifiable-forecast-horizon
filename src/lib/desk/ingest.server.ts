// Ingests training data: Coinbase 1m candles and Kalshi settled 15-minute windows (incremental + bounded backfill).
import { ASSETS } from "./assets";
import { verifyRules } from "./forecast";
import { kalshiGet } from "../kalshi.server";
import { coinbaseRange } from "../spot.server";
import { rulesHash, num, type RawMarket } from "./markets.server";
import { pool } from "./pool";
import type { Candle } from "./types";
import { closedCandleRange, isClosedHistoricalCandle } from "./historical-candles";
import type { Admin, Check } from "./server/admin";
import { persistFencedIngestion } from "./ingestion-persistence.server";

export const HISTORY_DAYS = 4.5;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");
const CHUNK = 300 * 60_000;

type Bounds = { candles: Record<string, { min: string; max: string; n: number }>; windows: Record<string, { min: string; max: string; n: number }> };

export async function runIngest(admin: Admin, now: number, ownerToken: string) {
  const { data, error } = await admin.rpc("ingest_bounds");
  if (error) throw new Error(`ingest_bounds: ${error.message}`);
  const b = (data ?? { candles: {}, windows: {} }) as unknown as Bounds;
  const horizon = now - HISTORY_DAYS * 86400_000;
  const jobs: { kind: "cb" | "kw"; asset: (typeof CRYPTO)[number]; start?: number; end?: number; path?: string }[] = [];
  for (const a of CRYPTO) {
    const cb = b.candles[a.id];
    const max = cb ? Date.parse(cb.max) : null;
    const min = cb ? Date.parse(cb.min) : null;
    if (max == null || now - max > 2 * 60_000) jobs.push({ kind: "cb", asset: a, start: Math.max(max != null ? max + 60_000 : now - CHUNK, now - CHUNK), end: now });
    if (min == null || min > horizon + 60_000) {
      const end = min ?? now - CHUNK;
      jobs.push({ kind: "cb", asset: a, start: end - CHUNK, end });
    }
    const kw = b.windows[a.id];
    const wmax = kw ? Date.parse(kw.max) : null;
    const wmin = kw ? Date.parse(kw.min) : null;
    jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmax != null ? `&min_close_ts=${Math.floor(wmax / 1000)}` : ""}` });
    if (wmin == null || wmin > horizon + 15 * 60_000) {
      jobs.push({ kind: "kw", asset: a, path: `/markets?series_ticker=${a.series}&status=settled&limit=200${wmin != null ? `&max_close_ts=${Math.floor(wmin / 1000) - 1}` : ""}` });
    }
  }
  const candleRows: Record<string, unknown>[] = [];
  const windowRows: Record<string, unknown>[] = [];
  const checks: Check[] = [];
  const results = await pool(jobs, 6, async (j) => {
    if (j.kind === "cb") {
      const range = closedCandleRange(j.start!, j.end!, now);
      if (!range) return 0;
      const cs: Candle[] = await coinbaseRange(j.asset.coinbase!, range.start, range.end);
      // Check the provider response again at the persistence boundary. Do not
      // trust that a provider obeys the requested time range.
      const closed = cs.filter((c) => isClosedHistoricalCandle(c, range));
      for (const c of closed) candleRows.push({ asset: j.asset.id, source: "coinbase", t: new Date(c.t).toISOString(), o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
      return closed.length;
    }
    const r = await kalshiGet<{ markets: RawMarket[] }>(j.path!);
    for (const m of r.body.markets) {
      if (m.status !== "finalized" || (m.result !== "yes" && m.result !== "no")) continue;
      const v = verifyRules(m, j.asset.series);
      windowRows.push({ ticker: m.ticker, asset: j.asset.id, series: j.asset.series, open_time: m.open_time, close_time: m.close_time, strike: num(m.floor_strike), result: m.result, expiration_value: num(m.expiration_value), yes_direction: v.yesDirection, rules_sha256: await rulesHash(m) });
    }
    return r.body.markets.length;
  });
  results.forEach((r, i) => {
    const j = jobs[i]!;
    const src = j.kind === "cb" ? "coinbase_candles" : "kalshi_settled";
    checks.push({ fingerprint: `ingest:${src}:${j.asset.id}`, ok: r.status === "fulfilled", category: "ingest", severity: "low", asset: j.asset.id,
      message: `${src} fetch failed: ${r.status === "rejected" ? String((r.reason as Error)?.message ?? r.reason) : ""}`, repair: "Retried automatically next minute", evidence: { at: new Date(now).toISOString() } });
  });
  const inserted = await persistFencedIngestion(admin, ownerToken, candleRows, windowRows);
  return { ...inserted, requests: jobs.length, checks };
}
