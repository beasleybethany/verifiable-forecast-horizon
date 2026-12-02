import { hasFreshClosedCandle, MINUTE_MS } from "./history-recovery";

const ASSETS = ["BTC", "ETH", "SOL", "XRP", "DOGE"] as const;
type HistoricalAsset = (typeof ASSETS)[number];
export type HistoryStatus = "fresh" | "stale" | "missing" | "unknown";
export type HistoricalCoverage = {
  checkedAt: string;
  assets: Array<{ asset: HistoricalAsset; latest: string | null; status: HistoryStatus }>;
};

function object(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Return only allowlisted assets and the most recent closed Coinbase candle timestamp. */
export function projectHistoricalCoverage(payload: unknown, now: number): HistoricalCoverage | null {
  const buckets = object(object(payload)?.["candles"]);
  if (!buckets || !Number.isFinite(now)) return null;
  return {
    checkedAt: new Date(now).toISOString(),
    assets: ASSETS.map((asset) => {
      if (!Object.prototype.hasOwnProperty.call(buckets, asset)) {
        return { asset, latest: null, status: "missing" };
      }
      const last = object(buckets[asset])?.["max"];
      const time = typeof last === "string" ? Date.parse(last) : NaN;
      if (!Number.isSafeInteger(time) || time % MINUTE_MS !== 0 || time + MINUTE_MS > now) {
        return { asset, latest: null, status: "unknown" };
      }
      return {
        asset,
        latest: new Date(time).toISOString(),
        status: hasFreshClosedCandle(time, now) ? "fresh" : "stale",
      };
    }),
  };
}
