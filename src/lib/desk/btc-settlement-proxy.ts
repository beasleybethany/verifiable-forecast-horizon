import { hasAgreedPrices, isFreshExchangeEvent, RECORDED_EVENT_MAX_AGE_MS } from "./feed-health";
import { hasFreshMarketQuote } from "./forecast";
import type { MarketView } from "./types";

/** Browser-only research, using existing last-trade evidence. Not CF Benchmarks
 * BRTI, quote midpoint, official settlement, or a forecast input. */
export const BTC_PROXY_SECONDS = 60;
const SECOND = 1000;
const VENUES = ["coinbase", "kraken", "bitstamp"] as const;
export type BtcProxyVenue = typeof VENUES[number];
export interface BtcProxyTrade {
  source: BtcProxyVenue;
  tradeId: string;
  price: number;
  eventAt: number;
  receivedAt: number;
}
export interface BtcProxyObservation {
  /** UTC browser-clock second bucket; no backdating or interpolated points. */
  second: number;
  observedAt: number;
  median: number;
  trades: BtcProxyTrade[];
  /** Sources that still use the same public trade as the preceding sample. */
  repeatedVenues: BtcProxyVenue[];
}
export interface BtcProxyState {
  lastObservedAt: number | null;
  current: BtcProxyObservation | null;
  samples: BtcProxyObservation[];
}
export const EMPTY_BTC_PROXY: BtcProxyState = { lastObservedAt: null, current: null, samples: [] };

const secondOf = (ms:number) => Math.floor(ms/SECOND)*SECOND;
const validTime = (ms:number) => Number.isSafeInteger(ms) && ms>=0 && ms<=8_640_000_000_000_000;
// Bitstamp microtimestamps can be fractional milliseconds. Retain that precision.
const validEventTime=(ms:number)=>Number.isFinite(ms)&&ms>=0&&ms<=8_640_000_000_000_000;

function freshTrade(trade:BtcProxyTrade, observedAt:number):boolean {
  return VENUES.includes(trade.source) && typeof trade.tradeId==="string" && trade.tradeId.length>0 && Number.isFinite(trade.price) && trade.price>0 &&
    validEventTime(trade.eventAt) && validTime(trade.receivedAt) &&
    isFreshExchangeEvent({ageMs:observedAt-trade.receivedAt,latencyMs:trade.receivedAt-trade.eventAt},RECORDED_EVENT_MAX_AGE_MS);
}

function makeObservation(trades:readonly BtcProxyTrade[], observedAt:number):BtcProxyObservation|null {
  if(!validTime(observedAt)) return null;
  // Duplicate venue evidence is ambiguous, never an extra independent vote.
  if(new Set(trades.map(t=>t.source)).size!==trades.length) return null;
  const usable=trades.filter(t=>freshTrade(t,observedAt)).map(t=>({...t})).sort((a,b)=>a.source.localeCompare(b.source));
  if(!usable.some(t=>t.source==="coinbase")||!usable.some(t=>t.source==="kraken")) return null;
  const prices=usable.map(t=>t.price).sort((a,b)=>a-b);
  const median=prices.length===2?prices[0]!/2+prices[1]!/2:prices[1]!;
  if(!Number.isFinite(median)||median<=0||!hasAgreedPrices((prices.at(-1)!-prices[0]!)/median*100)) return null;
  return {second:secondOf(observedAt),observedAt,median,trades:usable,repeatedVenues:[]};
}

/** Called only by the existing SpotFeeds clock. First usable observation of
 * each second is retained; gaps remain gaps, even if a timer resumes late.
 * Latest valid trades may remain unchanged within the existing 4s gate. */
export function observeBtcProxy(previous:BtcProxyState,trades:readonly BtcProxyTrade[],observedAt:number):BtcProxyState {
  if(!validTime(observedAt)) return EMPTY_BTC_PROXY;
  const second=secondOf(observedAt);
  const first=previous.lastObservedAt===null||observedAt<previous.lastObservedAt?[]:previous.samples;
  const samples=first.filter(s=>s.second>=second-(BTC_PROXY_SECONDS-1)*SECOND&&s.second<=second);
  const current=makeObservation(trades,observedAt);
  if(current) {
    const earlier=samples.at(-1);
    current.repeatedVenues=current.trades.filter(t=>earlier?.trades.some(q=>q.source===t.source&&q.tradeId===t.tradeId&&q.eventAt===t.eventAt&&q.receivedAt===t.receivedAt)).map(t=>t.source);
    if(!samples.some(s=>s.second===second)) samples.push(current);
  }
  return {lastObservedAt:observedAt,current,samples};
}

/** The feed and stream clocks tick independently. Once client evidence exists,
 * read the real browser clock instead of treating a lagged render tick as
 * future trade evidence. On SSR there is no client proxy or clock read. */
export function btcProxyLocalNow(proxy:BtcProxyState|undefined,streamLocalNow:number):number {
  return proxy&&typeof window!=="undefined"?Date.now():streamLocalNow;
}

/** Local display clock only: expiry must not be inferred from server offset.
 * The 60-s mean is exactly 60 consecutive valid one-second snapshots; each
 * is fresh at its recorded sample time, not artificially refreshed today. */
export function readBtcProxy(state:BtcProxyState|undefined,localNow:number):{
  current:BtcProxyObservation|null;samples:BtcProxyObservation[];average:number|null;anchorSecond:number|null;
} {
  if(!state||!validTime(localNow)||state.lastObservedAt===null||localNow<state.lastObservedAt) return {current:null,samples:[],average:null,anchorSecond:null};
  const second=secondOf(localNow);
  // Keep the most recently *sampled* second as the chart endpoint for <1s;
  // after a missed observation, advance the chart and leave the gap visible.
  const anchor=localNow-state.lastObservedAt<SECOND?secondOf(state.lastObservedAt):second;
  const samples=state.samples.filter(s=>{
    const verified=makeObservation(s.trades,s.observedAt);
    return s.second>=anchor-(BTC_PROXY_SECONDS-1)*SECOND&&s.second<=anchor&&s.observedAt<=localNow&&verified!==null&&
      verified.second===s.second&&verified.median===s.median&&verified.trades.length===s.trades.length;
  });
  const candidate=state.current;
  const verified=candidate?makeObservation(candidate.trades,candidate.observedAt):null;
  const current=candidate&&verified&&candidate.median===verified.median&&candidate.second===verified.second&&
    candidate.trades.length===verified.trades.length&&localNow>=candidate.observedAt&&localNow-candidate.observedAt<SECOND&&
    candidate.trades.every(t=>freshTrade(t,localNow))?candidate:null;
  const consecutive=samples.length===BTC_PROXY_SECONDS&&samples.every((s,i)=>s.second===anchor-(BTC_PROXY_SECONDS-1-i)*SECOND);
  const average=current&&consecutive?samples.reduce((sum,s)=>sum+s.median/BTC_PROXY_SECONDS,0):null;
  return {current,samples,average:average!==null&&Number.isFinite(average)?average:null,anchorSecond:anchor};
}

export interface BtcProxyRound {
  ticker:string;target:number;windowStart:number;windowEnd:number;rulesSha256:string;fetchedAt:number;
}
export type BtcRoundLock = {round:BtcProxyRound;conflict:boolean}|null;

function matchingKalshiSource(sourceUrl:string,ticker:string):boolean {
  try {
    const url=new URL(sourceUrl);
    if(url.protocol!=="https:"||url.username||url.password||url.port||
      !["external-api-read.kalshi.com","api.elections.kalshi.com"].includes(url.hostname)) return false;
    if(url.pathname===`/trade-api/v2/markets/${ticker}`) return !url.search;
    if(url.pathname!=="/trade-api/v2/markets") return false;
    if(url.searchParams.getAll("tickers").length===1&&!url.searchParams.has("series_ticker")) {
      const tickers=(url.searchParams.get("tickers")??"").split(",");
      return tickers.includes(ticker)&&new Set(tickers).size===tickers.length&&tickers.every(t=>/^KX[A-Z0-9-]+$/.test(t));
    }
    return !url.searchParams.has("tickers")&&url.searchParams.getAll("series_ticker").length===1&&
      url.searchParams.get("series_ticker")==="KXBTC15M"&&url.searchParams.get("status")==="open"&&url.searchParams.get("limit")==="5";
  } catch {return false;}
}

const MONTH_NAMES=["january","february","march","april","may","june","july","august","september","october","november","december"];
const ET_CLOCK=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"numeric",day:"numeric",
  hour:"numeric",minute:"2-digit",hour12:true,timeZoneName:"short"});
function namedRuleTime(text:string,expected:number):boolean {
  const match=/^(\d{1,2}):(\d{2}) (AM|PM) (EST|EDT|ET) on ([A-Za-z]+) (\d{1,2}), (\d{4})$/i.exec(text);
  if(!match||!validTime(expected)) return false;
  const month=MONTH_NAMES.findIndex(m=>m===match[5]!.toLowerCase()||m.slice(0,3)===match[5]!.toLowerCase())+1;
  if(!month) return false;
  try {
    const parts=Object.fromEntries(ET_CLOCK.formatToParts(new Date(expected)).map(p=>[p.type,p.value]));
    return Number(match[1])===Number(parts["hour"])&&Number(match[2])===Number(parts["minute"])&&
      match[3]!.toUpperCase()===parts["dayPeriod"]?.toUpperCase()&&
      (match[4]!.toUpperCase()==="ET"||match[4]!.toUpperCase()===parts["timeZoneName"]?.toUpperCase())&&
      month===Number(parts["month"])&&Number(match[6])===Number(parts["day"])&&Number(match[7])===Number(parts["year"]);
  } catch {return false;}
}
/** Source text form independently checked against archived KXBTC15M receipts.
 * Do not rely on the static asset registry or generic YES mapping alone. */
export function matchesBtcAverageRule(rules:unknown,windowStart:number,windowEnd:number):boolean {
  if(typeof rules!=="string") return false;
  const clause="the simple average of the (?:sixty|60) seconds of CF Benchmarks['’] BRTI before ";
  const match=new RegExp(`^If ${clause}(.+?) is at least ${clause}(.+?), then the market resolves to Yes\\.?$`,"i").exec(rules.trim().replace(/\s+/g," "));
  return !!match&&namedRuleTime(match[1]!,windowEnd)&&namedRuleTime(match[2]!,windowStart);
}

/** Verified inclusive BTC 60-second contract only. Do not infer a target from
 * spot data or use an old/missing Kalshi quote to present a current target. */
export function verifiedBtcProxyRound(market:MarketView|undefined,now:number):BtcProxyRound|null {
  if(!market||market.asset!=="BTC"||market.series!=="KXBTC15M"||!/^KXBTC15M-[A-Z0-9-]+$/.test(market.ticker)||
    market.mappingVerified!==true||market.yesDirection!=="UP"||market.settlementIndex!=="CF Benchmarks BRTI"||market.settlementAvgSec!==60||
    !matchingKalshiSource(market.sourceUrl,market.ticker)||!matchesBtcAverageRule(market.rulesPrimary,market.windowStart,market.windowEnd)||
    !["active","open"].includes(market.status)||!/^[a-f0-9]{64}$/i.test(market.rulesSha256)||
    !validTime(market.windowStart)||!validTime(market.windowEnd)||market.windowStart%900000!==0||market.windowEnd-market.windowStart!==900000||
    !Number.isFinite(now)||now<market.windowStart||now>=market.windowEnd||!hasFreshMarketQuote(market.fetchedAt,now)||
    market.fetchedAt<market.windowStart||typeof market.reference!=="number"||!Number.isFinite(market.reference)||market.reference<=0||
    !Number.isSafeInteger(Math.round(market.reference*100))||Math.round(market.reference*100)/100!==market.reference) return null;
  return {ticker:market.ticker,target:market.reference,windowStart:market.windowStart,windowEnd:market.windowEnd,rulesSha256:market.rulesSha256,fetchedAt:market.fetchedAt};
}

const sameRound=(a:BtcProxyRound,b:BtcProxyRound)=>a.ticker===b.ticker&&a.target===b.target&&a.windowStart===b.windowStart&&a.windowEnd===b.windowEnd&&a.rulesSha256===b.rulesSha256;

/** A conflicting otherwise-verifiable target/ticker/rules may not move the
 * locked target line. Quarantine this current round until a verified next one. */
export function advanceBtcRoundLock(prior:BtcRoundLock,candidate:BtcProxyRound|null,now:number):BtcRoundLock {
  if(!Number.isFinite(now)) return prior;
  if(prior&&now>=prior.round.windowEnd) prior=null;
  if(!candidate) return prior;
  if(!prior) return {round:candidate,conflict:false};
  if(prior.conflict) return prior;
  if(!sameRound(prior.round,candidate)) return {round:prior.round,conflict:true};
  return prior;
}

/** Never display stored target details as current without current confirmation. */
export function displayBtcProxyRound(lock:BtcRoundLock,candidate:BtcProxyRound|null):BtcProxyRound|null {
  return lock&&!lock.conflict&&candidate&&sameRound(lock.round,candidate)?candidate:null;
}
