import { EXPANDED_SERIES, expandedReadsPaused, type ExpandedMarket } from "./expanded-coverage";
import { kalshiPublicCooldownMs } from "../kalshi.server";
import { selectCurrentMarket } from "./market-identity";
import { verifyRules } from "./forecast";
import { num, readMarkets } from "./markets.server";

function quote(raw: string | undefined) {
  const value = num(raw);
  return value !== null && value > 0 && value < 1 ? value : null;
}
let cache: { at: number; rows: ExpandedMarket[] } | null = null;
let inFlight: Promise<ExpandedMarket[]> | null = null;

/** Bounded independent research reads. Never add these assets to model writes or alerts. */
export async function loadExpandedMarkets(): Promise<ExpandedMarket[]> {
  const paused = () => expandedReadsPaused(Date.now()) || kalshiPublicCooldownMs() > 0;
  const empty = ({asset,series}: typeof EXPANDED_SERIES[number], status: ExpandedMarket["status"]): ExpandedMarket => ({
    asset,series,ticker:null,reference:null,yesAsk:null,noAsk:null,windowEnd:null,observedAt:Date.now(),status,
  });
  if (paused()) return EXPANDED_SERIES.map(asset => empty(asset,"paused"));
  if (cache && Date.now() - cache.at < 15_000) return cache.rows;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const rows: ExpandedMarket[] = [];
    for (const assetConfig of EXPANDED_SERIES) {
      const {asset,series}=assetConfig;
      if (paused()) { rows.push(empty(assetConfig,"paused")); continue; }
      try {
        const response=await readMarkets(`/markets?series_ticker=${series}&status=open&limit=5`);
        const observedAt=response.fetchedAt;
        const m=selectCurrentMarket(response.body.markets,series,observedAt);
        if (!m || !verifyRules(m,series).yesDirection) { rows.push(empty(assetConfig,"unverified")); continue; }
        const reference=num(m.floor_strike);
        rows.push({asset,series,ticker:m.ticker,reference:reference!==null&&reference>0?reference:null,yesAsk:quote(m.yes_ask_dollars),noAsk:quote(m.no_ask_dollars),windowEnd:Date.parse(m.close_time),observedAt,status:"observed"});
      } catch { rows.push(empty(assetConfig,"unavailable")); }
    }
    if (!rows.some(row=>row.status==="paused")) cache={at:Date.now(),rows};
    return rows;
  })().finally(()=>{inFlight=null;});
  return inFlight;
}
