import { COVERAGE_GROUPS, expandedReadsPaused, type CoverageGroup, type CoverageSeries, type ExpandedMarket } from "./expanded-coverage";
import { kalshiPublicCooldownMs } from "../kalshi.server";
import { selectCurrentMarket } from "./market-identity";
import { verifyRules } from "./forecast";
import { num, readMarkets } from "./markets.server";

function quote(raw: string | undefined) {
  const value = num(raw);
  return value !== null && value > 0 && value < 1 ? value : null;
}
const cache = new Map<CoverageGroup, {at: number; rows: ExpandedMarket[]}>();
let inFlight: {group: CoverageGroup; promise: Promise<ExpandedMarket[]>} | null = null;
let lastReadAt: number | null = null;
const READ_INTERVAL_MS = 15_000;

/** Bounded independent research reads. Never add these assets to model writes or alerts. */
export async function loadExpandedMarkets(group: CoverageGroup = "existing"): Promise<ExpandedMarket[]> {
  const paused = () => expandedReadsPaused(Date.now()) || kalshiPublicCooldownMs() > 0;
  const seriesList = COVERAGE_GROUPS[group];
  const empty = ({asset,series}: CoverageSeries, status: ExpandedMarket["status"]): ExpandedMarket => ({
    asset,series,ticker:null,reference:null,yesAsk:null,noAsk:null,windowEnd:null,yesDirection:null,observedAt:Date.now(),status,
  });
  if (paused()) return seriesList.map(asset => empty(asset,"paused"));
  const cached = cache.get(group);
  if (cached && Date.now() >= cached.at && Date.now() - cached.at < READ_INTERVAL_MS) return cached.rows;
  if (inFlight?.group === group) return inFlight.promise;
  // One optional batch across all groups; switching groups cannot launch
  // thirteen additional reads or bypass the existing core checkpoint pause.
  if (inFlight || (lastReadAt !== null && Date.now() - lastReadAt < READ_INTERVAL_MS))
    return seriesList.map(asset => empty(asset,"paused"));
  lastReadAt = Date.now();
  const promise = (async () => {
    const rows: ExpandedMarket[] = [];
    for (const assetConfig of seriesList) {
      const {asset,series}=assetConfig;
      if (paused()) { rows.push(empty(assetConfig,"paused")); continue; }
      try {
        const response=await readMarkets(`/markets?series_ticker=${series}&status=open&limit=5`);
        const observedAt=response.fetchedAt;
        if (!Array.isArray(response.body.markets)) { rows.push(empty(assetConfig,"unavailable")); continue; }
        if (!response.body.markets.length) { rows.push(empty(assetConfig,"no-current")); continue; }
        const m=selectCurrentMarket(response.body.markets,series,observedAt);
        const mapping = m ? verifyRules(m,series).yesDirection : null;
        if (!m || !mapping) { rows.push(empty(assetConfig,"unverified")); continue; }
        const reference=num(m.floor_strike);
        rows.push({asset,series,ticker:m.ticker,reference:reference!==null&&reference>0?reference:null,yesAsk:quote(m.yes_ask_dollars),noAsk:quote(m.no_ask_dollars),windowEnd:Date.parse(m.close_time),yesDirection:mapping,observedAt,status:"observed"});
      } catch { rows.push(empty(assetConfig,"unavailable")); }
    }
    if (!rows.some(row=>row.status==="paused")) cache.set(group,{at:Date.now(),rows});
    return rows;
  })().finally(()=>{inFlight=null;});
  inFlight = {group,promise};
  return promise;
}
