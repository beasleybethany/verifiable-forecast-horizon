import { EXPANDED_SERIES, type ExpandedMarket } from "./expanded-coverage";
import { kalshiGet } from "../kalshi.server";
import { selectCurrentMarket } from "./market-identity";
import { verifyRules } from "./forecast";
import { num, type RawMarket } from "./markets.server";

function quote(raw: string | undefined) {
  const value = num(raw);
  return value !== null && value > 0 && value < 1 ? value : null;
}
let cache: { at: number; rows: ExpandedMarket[] } | null = null;
let inFlight: Promise<ExpandedMarket[]> | null = null;

/** Bounded independent research reads. Never add these assets to model writes or alerts. */
export async function loadExpandedMarkets(): Promise<ExpandedMarket[]> {
  if (cache && Date.now() - cache.at < 15_000) return cache.rows;
  if (inFlight) return inFlight;
  inFlight = Promise.all(EXPANDED_SERIES.map(async ({asset,series}): Promise<ExpandedMarket> => {
    const empty = (status: ExpandedMarket["status"]): ExpandedMarket => ({asset,series,ticker:null,reference:null,yesAsk:null,noAsk:null,windowEnd:null,observedAt:Date.now(),status});
    try {
      const response=await kalshiGet<{markets:RawMarket[]}>(`/markets?series_ticker=${series}&status=open&limit=5`);
      const observedAt=Date.now();
      const m=selectCurrentMarket(response.body.markets,series,observedAt);
      if (!m || !verifyRules(m,series).yesDirection) return empty("unverified");
      const reference=num(m.floor_strike);
      return {asset,series,ticker:m.ticker,reference:reference!==null&&reference>0?reference:null,yesAsk:quote(m.yes_ask_dollars),noAsk:quote(m.no_ask_dollars),windowEnd:Date.parse(m.close_time),observedAt,status:"observed"};
    } catch { return empty("unavailable"); }
  })).then(rows => {cache={at:Date.now(),rows};return rows;}).finally(()=>{inFlight=null;});
  return inFlight;
}
