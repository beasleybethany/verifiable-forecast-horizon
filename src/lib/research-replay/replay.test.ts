import {describe,expect,it} from "vitest";
import {ReplayBookSession} from "./kalshi-book";
import {singleBuyEstimate} from "./fixed-fee";
import {closingMinuteCoverage} from "./reference-window";

const opensAt=Date.UTC(2026,11,21,19),closesAt=opensAt+900_000,at=opensAt+180_000;
const btc="KXBTC15M-FIXTURE",eth="KXETH15M-FIXTURE";
const windows=[{ticker:btc,opensAt,closesAt},{ticker:eth,opensAt,closesAt}];
const snap=(ticker=btc,seq=2,sent=at)=>({type:"orderbook_snapshot",sid:1,seq,sending_ts_ms:sent,
  msg:{market_ticker:ticker,clock:15,yes_dollars_fp:[["0.5600","10.00"]],no_dollars_fp:[["0.4300","5.50"]]}});
const delta=(ticker=btc,seq=4, qty="1.00")=>({type:"orderbook_delta",sid:1,seq,sending_ts_ms:at+150,
  msg:{market_ticker:ticker,clock:14,price_dollars:"0.5700",delta_fp:qty,side:"yes"}});

describe("read-only order-book replay",()=>{
  it("follows subscription sequence across tickers, not the exchange clock, and inverts bids",()=>{
    const book=new ReplayBookSession(1,windows);
    expect(book.quote(btc,at)).toEqual({status:"awaiting-snapshot"});
    expect(book.apply(snap(),at+20)).toBe("applied");
    expect(book.apply(snap(eth,3),at+30)).toBe("applied");
    expect(book.apply(delta(),at+160)).toBe("applied");
    expect(book.quote(btc,at+161)).toMatchObject({status:"locked-crossed-or-extreme"});
    const lift=delta(btc,5,"-1.00");
    expect(book.apply(lift,at+170)).toBe("applied");
    expect(book.quote(btc,at+180)).toMatchObject({status:"research-quote",yesBid4:5600,noBid4:4300,yesAsk4:5700,noAsk4:4400});
    expect(book.quote(btc,at+5000)).toEqual({status:"stale"});
  });
  it("invalidates all known books on a subscription gap and requires a clean socket epoch",()=>{
    const book=new ReplayBookSession(1,windows);
    book.apply(snap(),at+20);
    book.apply(snap(eth,3),at+30);
    expect(book.apply(delta(btc,5),at+170)).toBe("reconnect-and-resnapshot");
    expect(book.quote(eth,at+170)).toEqual({status:"resync-required"});
    expect(book.apply(snap(btc,6),at+180)).toBe("reconnect-and-resnapshot");
    expect(new ReplayBookSession(1,windows).quote(btc,at+200)).toEqual({status:"awaiting-snapshot"});
  });
  it("fails closed without a source timestamp and clears books when an empty snapshot arrives",()=>{
    const book=new ReplayBookSession(1,windows);
    const {type,sid,seq,msg}=snap();
    expect(book.apply({type,sid,seq,msg},at+20)).toBe("applied");
    expect(book.quote(btc,at+25)).toEqual({status:"unknown-source-time"});
    expect(book.apply({type,sid,seq:3,sending_ts_ms:at+60,msg:{market_ticker:btc}},at+65)).toBe("applied");
    expect(book.quote(btc,at+70)).toEqual({status:"one-sided-or-empty"});
    expect(book.quote(btc,closesAt)).toEqual({status:"outside-window"});
  });
  it("rejects deltas before a snapshot or below zero quantity",()=>{
    expect(new ReplayBookSession(1,windows).apply(delta(),at+160)).toBe("reconnect-and-resnapshot");
    const book=new ReplayBookSession(1,windows);book.apply(snap(),at+20);
    expect(book.apply(delta(btc,3,"-0.01"),at+160)).toBe("reconnect-and-resnapshot");
  });
});

it.each([
  [9990n,100n,70n,999100n,1000000n],
  [9830n,100n,1170n,984200n,990000n],
  [9790n,100n,1440n,980500n,990000n],
  [5000n,100n,17500n,517500n,520000n],
  [550n,100n,3639n,58700n,60000n],
  [550n,1n,37n,600n,10000n],
] as const)("quotes a %s price / %s size single fill in both documented balance grids",(price4,quantity2,fee,direct,nonDirect)=>{
  const input={price4,quantity2,rateNumerator:7n,rateDenominator:100n} as const;
  expect(singleBuyEstimate({...input,grid:"direct"})).toMatchObject({tradeFeeMicros:fee,costMicros:direct});
  expect(singleBuyEstimate({...input,grid:"non-direct"})).toMatchObject({tradeFeeMicros:fee,costMicros:nonDirect});
});

it("does not assume that a zero quoted fee means zero non-direct rounding",()=>{
 expect(singleBuyEstimate({price4:9990n,quantity2:100n,grid:"non-direct",rateNumerator:0n,rateDenominator:100n}))
   .toMatchObject({tradeFeeMicros:0n,effectiveFeeMicros:1000n});
 expect(singleBuyEstimate({price4:0n,quantity2:100n,grid:"direct",rateNumerator:7n,rateDenominator:100n})).toBeNull();
});

it("excludes the start tick, includes close, refuses gaps and never substitutes a different index",()=>{
  const ticks=Array.from({length:60},(_,i)=>({indexId:"BRTI",sourceTsMs:closesAt-(59-i)*1000,value:100+i}));
  const outside={indexId:"BRTI",sourceTsMs:closesAt-60_000,value:1};
  expect(closingMinuteCoverage([outside,...ticks,{...ticks[0]!,indexId:"OTHER"}],"BRTI",closesAt))
    .toMatchObject({count:60,missing:0,researchAverage:129.5});
  expect(closingMinuteCoverage([outside,...ticks.slice(1)],"BRTI",closesAt)).toMatchObject({count:59,missing:1,researchAverage:null});
  expect(closingMinuteCoverage([...ticks,{...ticks[0]!,value:1}],"BRTI",closesAt)).toBeNull();
});
