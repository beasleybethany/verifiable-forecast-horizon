// Browser-only hypothetical exit comparison. Never sends an order or changes the settlement log.
import { DEFAULT_CONFIG, feeFor, hasFreshMarketQuote, MAX_MARKET_QUOTE_AGE_MS } from "./forecast";
import { practiceCost, type PracticeTrade } from "./practice-trades";
import { protectionMeta, RISK_POLICY, trailingStopCents } from "./risk-policy";
import type { MarketView } from "./types";

export type ExitTrigger = "hard_stop" | "stop_loss" | "take_profit" | "trailing_stop";
export type PaperExit = {
  trigger: ExitTrigger; quoteAt: number; observedAt: number; bid: number; fee: number; allowance: number; net: number;
};
export type ExitStudy = {
  key: string; highWater: number; lastQuoteAt: number; breaches: number; exit: PaperExit | null;
};

export const studyKey = (t: PracticeTrade) => JSON.stringify([t.asset,t.ticker,t.rules,t.start,t.end,t.captured,t.side]);
export const canStudy = (t: PracticeTrade) => t.price >= RISK_POLICY.minEntryPriceCents && t.price <= RISK_POLICY.maxEntryPriceCents;
export const newExitStudy = (t: PracticeTrade): ExitStudy => ({ key:studyKey(t), highWater:t.price, lastQuoteAt:t.captured, breaches:0, exit:null });

export function studyBid(trade: PracticeTrade, market: MarketView | undefined, now: number, enabled: boolean, feeVerified: boolean): number | null {
  if (!enabled || !feeVerified || !market || !market.mappingVerified || market.rulesSha256 !== trade.rules ||
      market.asset !== trade.asset || market.ticker !== trade.ticker || market.windowStart !== trade.start || market.windowEnd !== trade.end ||
      !["open","active"].includes(market.status) || now < trade.captured || now >= trade.end ||
      market.fetchedAt <= trade.captured || !hasFreshMarketQuote(market.fetchedAt, now)) return null;
  const raw = trade.side === "YES" ? market.yesBid : market.noBid;
  if (raw == null || !Number.isFinite(raw) || raw <= 0 || raw >= 1) return null;
  const bid = Math.floor(raw * 100 + 1e-9);
  return bid >= 1 && bid <= 99 ? bid : null;
}

export function advanceExitStudy(trade: PracticeTrade, study: ExitStudy, market: MarketView | undefined, now: number, enabled: boolean, feeVerified: boolean): ExitStudy {
  if (study.exit || !canStudy(trade) || study.key !== studyKey(trade)) return study;
  const bid = studyBid(trade,market,now,enabled,feeVerified);
  if (bid === null || !market) return study.breaches ? {...study,breaches:0} : study;
  if (market.fetchedAt <= study.lastQuoteAt) return study;
  const levels = protectionMeta(trade.price);
  const highWater = Math.max(study.highWater,bid);
  const trailing = trailingStopCents(highWater,trade.price);
  // Only consecutive fresh observations count. The same cached bid does not count twice.
  const consecutive = market.fetchedAt - study.lastQuoteAt <= MAX_MARKET_QUOTE_AGE_MS;
  const breaches = bid <= levels.stopLossCents ? Math.min(RISK_POLICY.confirmPolls,(consecutive ? study.breaches : 0)+1) : 0;
  const next = {...study,highWater,lastQuoteAt:market.fetchedAt,breaches};
  const trigger: ExitTrigger | null = bid <= levels.hardStopCents ? "hard_stop"
    : bid >= levels.takeProfitCents && levels.takeProfitCents > trade.price ? "take_profit"
    : trailing !== null && bid <= trailing ? "trailing_stop"
    : bid <= levels.stopLossCents && levels.stopLossCents < trade.price && breaches >= RISK_POLICY.confirmPolls ? "stop_loss" : null;
  if (!trigger) return next;
  const feeDollars = feeFor(bid / 100,true);
  if (feeDollars === null) return next;
  const fee = Math.ceil(feeDollars*100-1e-9);
  const allowance = Math.ceil(DEFAULT_CONFIG.extraCost*100-1e-9);
  return {...next,exit:{trigger,quoteAt:market.fetchedAt,observedAt:now,bid,fee,allowance,net:bid-fee-allowance-practiceCost(trade)}};
}

export function parseExitStudies(raw: string | null, trades: readonly PracticeTrade[]): ExitStudy[] {
  if (!raw) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const out: ExitStudy[] = [];
    for (const t of trades) {
      const key=studyKey(t);
      const r=rows.find(x=>x?.key===key) as ExitStudy | undefined;
      if (!canStudy(t) || !r || !Number.isSafeInteger(r.highWater) || r.highWater<t.price || r.highWater>99 ||
          !Number.isSafeInteger(r.lastQuoteAt) || r.lastQuoteAt<t.captured || r.lastQuoteAt>=t.end ||
          !Number.isSafeInteger(r.breaches) || r.breaches<0 || r.breaches>RISK_POLICY.confirmPolls) continue;
      if (r.exit!==null) {
        const e=r.exit;
        if (!e || !["hard_stop","stop_loss","take_profit","trailing_stop"].includes(e.trigger) ||
          ![e.quoteAt,e.observedAt,e.bid,e.fee,e.allowance,e.net].every(Number.isSafeInteger) ||
          e.quoteAt!==r.lastQuoteAt || e.quoteAt<=t.captured || e.observedAt>=t.end || !hasFreshMarketQuote(e.quoteAt,e.observedAt) ||
          e.bid<1 || e.bid>99 || e.fee!==Math.ceil((feeFor(e.bid/100,true)??-1)*100-1e-9) ||
          e.allowance!==Math.ceil(DEFAULT_CONFIG.extraCost*100-1e-9) || e.net!==e.bid-e.fee-e.allowance-practiceCost(t)) continue;
      }
      out.push(r);
    }
    return out;
  } catch { return []; }
}
