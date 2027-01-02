import { describe, expect, it, vi } from "vitest";
import { advanceBtcRoundLock, btcProxyLocalNow, displayBtcProxyRound, EMPTY_BTC_PROXY, matchesBtcAverageRule, observeBtcProxy, readBtcProxy, verifiedBtcProxyRound, type BtcProxyState, type BtcProxyTrade } from "./btc-settlement-proxy";
import type { MarketView } from "./types";

const start=Date.parse("2027-01-02T08:00:00Z");
const source=(id:BtcProxyTrade["source"],at:number,price:number,tradeId=`${id}-${at}`):BtcProxyTrade=>({source:id,tradeId,price,eventAt:at,receivedAt:at});
const prices=(at:number,price=10000)=>[source("coinbase",at,price-.1),source("kraken",at,price+.1)];
const market=(patch:Partial<MarketView>={}):MarketView=>({asset:"BTC",series:"KXBTC15M",ticker:"KXBTC15M-27JAN020315-15",title:"BTC",status:"active",windowStart:start,windowEnd:start+900000,reference:10000.12,yesAsk:null,noAsk:null,yesBid:null,noBid:null,yesAskSize:null,volume:null,rulesPrimary:"If the simple average of the sixty seconds of CF Benchmarks' BRTI before 3:15 AM EST on Jan 2, 2027 is at least the simple average of the sixty seconds of CF Benchmarks' BRTI before 3:00 AM EST on January 2, 2027, then the market resolves to Yes.",rulesSha256:"a".repeat(64),yesDirection:"UP",mappingVerified:true,verificationNote:"Verified",settlementIndex:"CF Benchmarks BRTI",settlementAvgSec:60,sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets/KXBTC15M-27JAN020315-15",fetchedAt:start+800000,...patch});
function fullSample(startAt=start):BtcProxyState {
  let state=EMPTY_BTC_PROXY;
  for(let i=0;i<60;i++) state=observeBtcProxy(state,prices(startAt+i*1000,10000+i),startAt+i*1000);
  return state;
}

describe("distinct browser-second BTC last-trade snapshots",()=>{
  it("uses exactly 60 time buckets, equal weight, with original event and receipt provenance",()=>{
    const state=fullSample();const read=readBtcProxy(state,start+59000);
    expect(read.samples).toHaveLength(60);expect(read.average).toBeCloseTo(10029.5,9);
    expect(read.current?.median).toBeCloseTo(10059,9);
    expect(read.samples[59]).toMatchObject({second:start+59000,observedAt:start+59000,trades:[{source:"coinbase",tradeId:`coinbase-${start+59000}`,eventAt:start+59000,receivedAt:start+59000},{source:"kraken",eventAt:start+59000,receivedAt:start+59000}]});
    expect(readBtcProxy(fullSample(),start+60000).average).toBeNull();
  });
  it("uses actual browser time after an asynchronous feed sample, without accepting genuine future or stale evidence",()=>{
    const proxy=fullSample();
    const laggedStreamTick=start+58900;
    const clock=vi.spyOn(Date,"now").mockReturnValue(start+59020);
    try {
      expect(readBtcProxy(proxy,laggedStreamTick).average).toBeNull();
      expect(readBtcProxy(proxy,btcProxyLocalNow(proxy,laggedStreamTick)).average).toBeCloseTo(10029.5,9);
      expect(btcProxyLocalNow(undefined,laggedStreamTick)).toBe(laggedStreamTick);
      clock.mockReturnValue(start+58999);
      expect(readBtcProxy(proxy,btcProxyLocalNow(proxy,laggedStreamTick)).average).toBeNull();
      clock.mockReturnValue(start+60000);
      expect(readBtcProxy(proxy,btcProxyLocalNow(proxy,laggedStreamTick)).average).toBeNull();
    } finally {clock.mockRestore();}
  });
  it("does not double-weight updates within a second or replace its initial observation",()=>{
    let state=observeBtcProxy(EMPTY_BTC_PROXY,prices(start,10000),start);
    state=observeBtcProxy(state,prices(start+500,10001),start+500);
    expect(state.samples).toHaveLength(1);expect(state.samples[0]?.median).toBe(10000);expect(state.current?.median).toBe(10001);
  });
  it("can sample an unchanged still-fresh trade within 4s but marks reuse; never invents a new trade",()=>{
    const ticks=prices(start);let state=observeBtcProxy(EMPTY_BTC_PROXY,ticks,start);
    state=observeBtcProxy(state,ticks,start+1000);
    expect(state.samples[1]?.repeatedVenues).toEqual(["coinbase","kraken"]);
    expect(state.samples[1]?.trades).toEqual(ticks);
    state=observeBtcProxy(state,ticks,start+4000);expect(state.current?.median).toBe(10000);
    state=observeBtcProxy(state,ticks,start+4001);expect(state.current).toBeNull();
    expect(readBtcProxy(state,start+4001).average).toBeNull();
  });
  it("retains original fractional-ms Bitstamp provenance without treating it as a midpoint",()=>{
    const ticks=[...prices(start),{...source("bitstamp",start,10000.3),eventAt:start-.125}];
    const state=observeBtcProxy(EMPTY_BTC_PROXY,ticks,start);
    expect(state.current?.trades.find(t=>t.source==="bitstamp")?.eventAt).toBe(start-.125);
    expect(state.current?.median).toBeCloseTo(10000.1,9);
  });
  it.each([
    ["stale Coinbase",[source("coinbase",start-4001,10000),source("kraken",start,10000)]],
    ["future receipt",[{...source("coinbase",start,10000),receivedAt:start+1},source("kraken",start,10000)]],
    ["future event",[{...source("coinbase",start,10000),eventAt:start+1},source("kraken",start,10000)]],
    ["missing critical venue",[source("kraken",start,10000),source("bitstamp",start,10000)]],
    ["duplicate venue",[...prices(start),source("coinbase",start,10000)]],
    ["disagreement",[source("coinbase",start,10000),source("kraken",start,10020)]],
    ["invalid price",[source("coinbase",start,NaN),source("kraken",start,10000)]],
  ] as const)("fails closed for %s",(_name,ticks)=>{
    expect(observeBtcProxy(EMPTY_BTC_PROXY,ticks,start)).toMatchObject({samples:[],current:null});
  });
  it("never fills missing seconds; a full consecutive sequence is necessary after a gap",()=>{
    let state=EMPTY_BTC_PROXY;
    for(let i=0;i<60;i++) if(i!==30) state=observeBtcProxy(state,prices(start+i*1000),start+i*1000);
    expect(readBtcProxy(state,start+59000)).toMatchObject({average:null,samples:expect.any(Array)});
    expect(readBtcProxy(state,start+59000).samples).toHaveLength(59);
    for(let i=60;i<=89;i++) state=observeBtcProxy(state,prices(start+i*1000),start+i*1000);
    expect(readBtcProxy(state,start+89000).average).toBeNull();
    state=observeBtcProxy(state,prices(start+90000),start+90000);
    expect(readBtcProxy(state,start+90000).average).toBeCloseTo(10000,8);
  });
  it("an invalid current observation and a backward browser clock cannot revive a mean",()=>{
    const good=fullSample();
    expect(readBtcProxy(good,start+58000)).toMatchObject({current:null,average:null,samples:[]});
    expect(readBtcProxy(observeBtcProxy(good,[],start+59500),start+59500).average).toBeNull();
    const reset=observeBtcProxy(good,prices(start+1000),start+1000);
    expect(reset.samples).toHaveLength(1);expect(readBtcProxy(reset,start+1000).average).toBeNull();
  });
  it("rejects stale previously-accepted venue evidence at display without recomputing a new median",()=>{
    let state=fullSample();const now=start+60000;
    const ticks=[source("coinbase",now-3900,10000),source("kraken",now,10000),source("bitstamp",now,10000)];
    state=observeBtcProxy(state,ticks,now);
    expect(readBtcProxy(state,now).average).not.toBeNull();
    expect(readBtcProxy(state,now+101)).toMatchObject({current:null,average:null});
  });
});

describe("fresh matched official BTC target and local round lock",()=>{
  const now=start+801000;
  it("accepts only official primary/compat source for same verified KXBTC15M ticker",()=>{
    expect(verifiedBtcProxyRound(market(),now)).toMatchObject({target:10000.12,windowEnd:start+900000});
    expect(verifiedBtcProxyRound(market({sourceUrl:"https://api.elections.kalshi.com/trade-api/v2/markets?tickers=KXBTC15M-27JAN020315-15,KXETH15M-OTHER"}),now)).not.toBeNull();
    expect(verifiedBtcProxyRound(market({sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open&limit=5"}),now)).not.toBeNull();
    expect(verifiedBtcProxyRound(market({sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets?series_ticker=KXETH15M&status=open&limit=5"}),now)).toBeNull();
  });
  it.each([
    {asset:"ETH" as const},{series:"KXETH15M"},{ticker:"KXBTC15M-other"},{mappingVerified:false},
    {yesDirection:"DOWN" as const},{settlementAvgSec:0},{rulesSha256:"invalid"},{rulesPrimary:"Unknown rule"},
    {rulesPrimary:market().rulesPrimary.replace("sixty seconds","30 seconds")},{rulesPrimary:market().rulesPrimary.replace("3:00 AM","2:45 AM")},{rulesPrimary:market().rulesPrimary.replace("CF Benchmarks' BRTI","Coinbase")},
    {reference:10000.123456},{reference:null},{status:"closed"},{windowEnd:start+899999},
    {fetchedAt:now-4001},{fetchedAt:now+1},{sourceUrl:"https://example.com/trade-api/v2/markets/KXBTC15M-27JAN020315-15"},
    {sourceUrl:"https://external-api-read.demo.kalshi.co/trade-api/v2/markets/KXBTC15M-27JAN020315-15"},
  ])("rejects invalid target provenance %j",patch=>{expect(verifiedBtcProxyRound(market(patch),now)).toBeNull();});
  it("accepts archived official primary template only when both named ET times match the window",()=>{
    const archived="If the simple average of the sixty seconds of CF Benchmarks' BRTI before 4:30 AM EST on Jan 2, 2027 is at least the simple average of the sixty seconds of CF Benchmarks' BRTI before 4:15 AM EST on January 2, 2027, then the market resolves to Yes.";
    expect(matchesBtcAverageRule(archived,Date.parse("2027-01-02T09:15Z"),Date.parse("2027-01-02T09:30Z"))).toBe(true);
    expect(matchesBtcAverageRule(archived,Date.parse("2027-01-02T09:00Z"),Date.parse("2027-01-02T09:30Z"))).toBe(false);
    expect(matchesBtcAverageRule(archived.replace(/sixty/g,"60"),Date.parse("2027-01-02T09:15Z"),Date.parse("2027-01-02T09:30Z"))).toBe(true);
  });
  it("hides the line immediately on conflicting target and latches conflict for the round",()=>{
    const original=verifiedBtcProxyRound(market(),now)!;
    let lock=advanceBtcRoundLock(null,original,now);
    expect(displayBtcProxyRound(lock,original)?.target).toBe(10000.12);
    expect(displayBtcProxyRound(lock,null)).toBeNull();
    const conflict=verifiedBtcProxyRound(market({reference:10001.12}),now)!;
    expect(displayBtcProxyRound(lock,conflict)).toBeNull();
    lock=advanceBtcRoundLock(lock,conflict,now);
    expect(lock?.conflict).toBe(true);expect(displayBtcProxyRound(lock,original)).toBeNull();
    const nextStart=start+900000,nextNow=nextStart+1000;
    const next=verifiedBtcProxyRound(market({ticker:"KXBTC15M-next",sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets/KXBTC15M-next",windowStart:nextStart,windowEnd:nextStart+900000,fetchedAt:nextNow,reference:10002.12}),nextNow);
    // Official tickers are upper-case; use a correctly matched next-round ID.
    expect(next).toBeNull();
    const validNext=verifiedBtcProxyRound(market({ticker:"KXBTC15M-NEXT",sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets/KXBTC15M-NEXT",windowStart:nextStart,windowEnd:nextStart+900000,fetchedAt:nextNow,reference:10002.12,rulesPrimary:market().rulesPrimary.replace("3:15 AM","3:30 AM").replace("3:00 AM","3:15 AM")}),nextNow)!;
    expect(displayBtcProxyRound(advanceBtcRoundLock(lock,validNext,nextNow),validNext)?.target).toBe(10002.12);
  });
});
