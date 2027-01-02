import { render,screen } from "@testing-library/react";
import { describe,expect,it } from "vitest";
import { BtcSettlementProxy } from "./BtcSettlementProxy";
import { EMPTY_BTC_PROXY,observeBtcProxy,type BtcProxyTrade } from "@/lib/desk/btc-settlement-proxy";
import type { MarketView } from "@/lib/desk/types";

const start=Date.parse("2027-01-02T08:00:00Z"), localNow=start+850000, now=localNow+100;
const market:MarketView={asset:"BTC",series:"KXBTC15M",ticker:"KXBTC15M-27JAN020315-15",title:"BTC",status:"active",windowStart:start,windowEnd:start+900000,reference:10000.12,yesAsk:null,noAsk:null,yesBid:null,noBid:null,yesAskSize:null,volume:null,rulesPrimary:"If the simple average of the sixty seconds of CF Benchmarks' BRTI before 3:15 AM EST on Jan 2, 2027 is at least the simple average of the sixty seconds of CF Benchmarks' BRTI before 3:00 AM EST on January 2, 2027, then the market resolves to Yes.",rulesSha256:"a".repeat(64),yesDirection:"UP",mappingVerified:true,verificationNote:"Verified",settlementIndex:"CF Benchmarks BRTI",settlementAvgSec:60,sourceUrl:"https://external-api-read.kalshi.com/trade-api/v2/markets/KXBTC15M-27JAN020315-15",fetchedAt:now-500};
function observed(gap=false){
  let proxy=EMPTY_BTC_PROXY;
  for(let i=0;i<60;i++){
    if(gap&&i===30) continue;
    const at=localNow-59000+i*1000;
    const trades:BtcProxyTrade[]=[{source:"coinbase",tradeId:`cb${i}`,price:10005,eventAt:at,receivedAt:at},{source:"kraken",tradeId:`kr${i}`,price:10005,eventAt:at,receivedAt:at}];
    proxy=observeBtcProxy(proxy,trades,at);
  }
  return proxy;
}

describe("BTC settlement-window research display",()=>{
  it("shows a real sampled 60s proxy, locked verified target and scheduled final minute without a settlement claim",()=>{
    const {container}=render(<BtcSettlementProxy proxy={observed()} market={market} now={now} localNow={localNow}/>);
    expect(screen.getByText("Exchange proxy, not official BRTI")).toBeVisible();
    expect(screen.getByText("60/60 retained valid one-second samples · complete sequence")).toBeVisible();
    expect(screen.getByText("Final 60-second averaging window is scheduled now.")).toBeVisible();
    expect(screen.getByText("$10,000.12")).toBeVisible();
    expect(screen.getAllByText("$10,005.00").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector("[data-proxy-target-line]")).not.toBeNull();
    expect(container.querySelector("[data-final-minute-zone]")).not.toBeNull();
    expect(screen.getByRole("timer")).toHaveAccessibleName("Time to scheduled contract close");
  });
  it("keeps a chart gap disconnected and withholds the average if a second is missing",()=>{
    const {container}=render(<BtcSettlementProxy proxy={observed(true)} market={market} now={now} localNow={localNow}/>);
    expect(screen.getByText(/59\/60 retained valid/)).toBeVisible();
    const path=container.querySelector("[data-proxy-observed-path]")?.getAttribute("d")??"";
    expect(path.match(/M/g)).toHaveLength(2);
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(2); // avg and avg distance
  });
  it("shows no invented chart, target, countdown or average on disconnected input",()=>{
    const {container}=render(<BtcSettlementProxy proxy={undefined} market={undefined} now={now} localNow={localNow}/>);
    expect(screen.getByText(/Waiting for a fresh, verified BTC contract/)).toBeVisible();
    expect(screen.getByText(/Waiting for fresh, independently observed exchange trade snapshots/)).toBeVisible();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(container.querySelector("[data-proxy-target-line]")).toBeNull();
  });
  it("never moves the target line on a confirmed same-round conflict",()=>{
    const {container,rerender}=render(<BtcSettlementProxy proxy={observed()} market={market} now={now} localNow={localNow}/>);
    rerender(<BtcSettlementProxy proxy={observed()} market={{...market,reference:10001.12}} now={now} localNow={localNow}/>);
    expect(screen.getByText(/Conflicting current-round details/)).toBeVisible();
    expect(container.querySelector("[data-proxy-target-line]")).toBeNull();
    rerender(<BtcSettlementProxy proxy={observed()} market={market} now={now} localNow={localNow}/>);
    expect(container.querySelector("[data-proxy-target-line]")).toBeNull();
  });
  it("uses the existing local vs server clocks separately and suppresses stale rolling data",()=>{
    const {rerender}=render(<BtcSettlementProxy proxy={observed()} market={market} now={now} localNow={localNow}/>);
    // The server quote is still fresh but the browser trade snapshot is old.
    rerender(<BtcSettlementProxy proxy={observed()} market={market} now={now+1000} localNow={localNow+1000}/>);
    expect(screen.getByText(/Current trade evidence unavailable/)).toBeVisible();
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText("$10,000.12")).toBeVisible();
  });
});
