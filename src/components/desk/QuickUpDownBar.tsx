import { SITE_COPY } from "@/lib/desk/site-copy";
import {useEffect,useState} from "react";
import {fmtCentralTimestamp,fmtUsd} from "@/lib/desk/format";
import {usableReviewQuote} from "./KalshiMarketReview";
import type {QuoteStatus} from "./DataStatus";
import type {MarketView} from "@/lib/desk/types";

type Props={asset:string;market:MarketView|undefined;now:number;quoteStatus:QuoteStatus;cooldownNote?:string|undefined;spotPrice:number|null;onReview:()=>void};
export function QuickUpDownBar({asset,market,now,quoteStatus,cooldownNote,spotPrice,onReview}:Props){
  const fresh=quoteStatus==="Fresh"&&usableReviewQuote(market??null,now)?market!:null;
  const [last,setLast]=useState<MarketView|null>(null);
  useEffect(()=>{
    if(fresh)setLast(previous=>previous&&previous.asset===fresh.asset&&previous.ticker===fresh.ticker&&previous.fetchedAt>=fresh.fetchedAt?previous:fresh);
  },[fresh]);
  // A remembered price is display-only and cannot cross contract, asset or time-window boundaries.
  const remembered=last&&last.asset===asset&&last.windowStart<=now&&now<last.windowEnd&&last.fetchedAt<=now&&
    (!market||market.ticker===last.ticker)&&["Stale","Cooling down","Unavailable","Connecting"].includes(quoteStatus)?last:null;
  const shown=fresh??remembered;
  const stale=!!shown&&!fresh;
  const target=fresh?.reference;
  const comparison=typeof target==="number"&&Number.isFinite(target)&&typeof spotPrice==="number"&&Number.isFinite(spotPrice)&&spotPrice>0
    ?spotPrice===target?"Exchange price is at the goal right now.":spotPrice>target?"Exchange price is above the goal right now.":"Exchange price is below the goal right now.":null;
  return <section className="quick-quote-strip" aria-label="YES and NO asking prices">
    <p className="quick-quote-caption"><strong>{stale?SITE_COPY.home.lastPrices:fresh?SITE_COPY.home.ask:SITE_COPY.home.waitingPrices}</strong>{stale&&shown&&<> · {Math.floor(Math.max(0,now-shown.fetchedAt)/1000)}s ago · {fmtCentralTimestamp(shown.fetchedAt)}</>}{quoteStatus==="Cooling down"&&cooldownNote&&<> · {cooldownNote}</>}</p>
    <div className="grid grid-cols-2 gap-2">
      {(["UP","DOWN"] as const).map(direction=>{
        const side=shown?(shown.yesDirection===direction?"YES":"NO"):null;
        const ask=side==="YES"?shown?.yesAsk:side==="NO"?shown?.noAsk:null;
        const label=side?direction+" ("+side+")":direction==="UP"?"YES":"NO";
        return <button key={direction} type="button" disabled={!fresh} className="quick-quote-button" data-direction={shown?direction.toLowerCase():"unknown"} onClick={onReview}
          aria-label={fresh?"Review "+label+" asking price, "+fmtUsd(ask!,4):stale&&ask!=null?label+" historical asking price "+fmtUsd(ask,4)+", not current":label+" asking price unavailable"}>
          <span>{shown&&(direction==="UP"?"▲ ":"▼ ")}{label}</span>
          <strong>{ask==null?"—":fmtUsd(ask,4).replace(/(\.\d{2})0+$/,"$1")}</strong>
          <span className="quick-quote-small">{stale?"Historical only":fresh?"View price details":"No current quote"}</span>
        </button>
      })}
    </div>
    {comparison&&<p className="quick-quote-caption">{comparison} The official settlement can differ.</p>}
  </section>;
}
