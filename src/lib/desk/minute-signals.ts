import { z } from "zod";
import { ASSETS } from "./assets";
import { MARKS, DEFAULT_CONFIG, forecast, hasFreshMarketQuote, type Guards } from "./forecast";
import type { MarketView } from "./types";
import type { Evidence } from "../spot.server";

export const MINUTE_MS = 60_000;
export const MINUTE_SIGNAL_STALE_MS = 90_000;

const snapshotSchema = z.object({
  asset: z.enum(["BTC","ETH","SOL","XRP","DOGE","GOLD","SILVER","OIL"]),
  ticker: z.string().max(200).nullable(),
  scheduledAt: z.number().int().nonnegative(),
  observedAt: z.number().int().nonnegative().nullable(),
  windowEnd: z.number().int().nonnegative().nullable(),
  pUp: z.number().min(0).max(1).nullable(),
  signal: z.enum(["NO SIGNAL","NO EDGE","ENTER YES","ENTER NO"]),
  quality: z.enum(["HIGH","MEDIUM","LOW"]),
  researchOnly: z.boolean(),
  reason: z.string().max(180),
});
export type MinuteSignal = z.infer<typeof snapshotSchema>;

export function minuteBucket(now: number) {
  return Math.floor(now / MINUTE_MS) * MINUTE_MS;
}

/** Fresh directional estimates every minute, without changing the established
 * four-checkpoint score or widening the actionable trading window. */
export function buildMinuteSignals(views: MarketView[], evidence: Map<string, Evidence>, guards: Record<string, Guards>, scheduledAt: number): MinuteSignal[] {
  return ASSETS.map((asset): MinuteSignal => {
    const m = views.find(v => v.asset === asset.id);
    const e = evidence.get(asset.id);
    const g = guards[asset.id];
    const minute = m ? Math.floor((scheduledAt - m.windowStart) / MINUTE_MS) : -1;
    const canonical = MARKS.some(mark => mark === minute);
    const base: MinuteSignal = {
      asset: asset.id, ticker: m?.ticker ?? null, scheduledAt, observedAt: e?.observedAt ?? null,
      windowEnd: m && Number.isSafeInteger(m.windowEnd) ? m.windowEnd : null,
      pUp: null, signal: "NO SIGNAL", quality: "LOW", researchOnly: !canonical, reason: "Current market or evidence unavailable",
    };
    if (asset.kind !== "crypto") return { ...base, reason: "No independent spot feed configured" };
    if (!m || !e || !g || !m.mappingVerified || !Number.isSafeInteger(m.windowStart) ||
        m.windowEnd - m.windowStart !== 15 * MINUTE_MS || scheduledAt < m.windowStart ||
        scheduledAt >= m.windowEnd || !Number.isSafeInteger(e.observedAt) ||
        e.observedAt < scheduledAt || e.observedAt >= scheduledAt + MINUTE_MS || e.observedAt >= m.windowEnd ||
        !hasFreshMarketQuote(m.fetchedAt, e.observedAt)) return base;
    try {
      const f = forecast({ market: m, live: e.live, guards: g, now: e.observedAt, config: DEFAULT_CONFIG });
      const pUp = f.pUp != null && Number.isFinite(f.pUp) && f.pUp >= 0 && f.pUp <= 1 ? f.pUp : null;
      const eligible = canonical && g.feeVerified && f.modelValidated && pUp !== null && f.quality !== "LOW";
      return {
        ...base, pUp, quality: f.quality, signal: eligible ? f.signal : "NO SIGNAL",
        reason: pUp === null ? "Forecast unavailable: current evidence did not pass validation"
          : !canonical ? "Additional minute · research estimate only; not a validated entry"
          : !g.feeVerified ? "Fees not verified"
          : !f.modelValidated ? "Model not validated"
          : f.signal === "ENTER YES" || f.signal === "ENTER NO" ? "Existing entry gates passed"
          : "Existing safety or entry-window gates withheld an entry",
      };
    } catch {
      return { ...base, reason: "Forecast unavailable: model or feature error" };
    }
  });
}

/** Read only the explicit safe snapshot fields from the latest scheduled stage. */
export function publicMinuteSignals(steps: unknown, now: number): MinuteSignal[] {
  const result = z.object({ result: z.object({ minuteSignals: z.array(snapshotSchema).max(8) }) }).safeParse(steps);
  if (!result.success || !Number.isFinite(now)) return [];
  const items = result.data.result.minuteSignals;
  if (new Set(items.map(s => s.asset)).size !== items.length) return [];
  return items.map(s => {
    const validTime = s.scheduledAt % MINUTE_MS === 0 && s.scheduledAt <= now &&
      now - s.scheduledAt < MINUTE_SIGNAL_STALE_MS &&
      s.observedAt !== null && s.observedAt >= s.scheduledAt &&
      s.observedAt < s.scheduledAt + MINUTE_MS && s.observedAt <= now &&
      s.windowEnd !== null && now < s.windowEnd;
    return validTime ? s : { ...s, pUp: null, signal: "NO SIGNAL", quality: "LOW", reason: "Snapshot unavailable or expired" };
  });
}
