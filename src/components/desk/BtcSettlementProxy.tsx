import { useEffect, useState } from "react";
import { advanceBtcRoundLock, displayBtcProxyRound, readBtcProxy, verifiedBtcProxyRound, type BtcProxyObservation, type BtcProxyRound, type BtcProxyState, type BtcRoundLock } from "@/lib/desk/btc-settlement-proxy";
import { fmtClock, fmtUsd } from "@/lib/desk/format";
import type { MarketView } from "@/lib/desk/types";

const utc=(ms:number)=>new Date(ms).toISOString().slice(11,19)+" UTC";
const utcPrecise=(ms:number)=>new Date(ms).toISOString().slice(11,23)+" UTC";
const signed=(n:number)=>`${n>0?"+":n<0?"−":""}${fmtUsd(Math.abs(n),2)}`;
function distance(price:number|null,round:BtcProxyRound|null):string {
  if(price===null||!round) return "Unavailable";
  const difference=price-round.target,percentage=difference/round.target*100;
  return Number.isFinite(difference)&&Number.isFinite(percentage)
    ? `${signed(difference)} (${percentage>0?"+":percentage<0?"−":""}${Math.abs(percentage).toFixed(4)}%)` : "Unavailable";
}

function ProxyChart({samples,anchorSecond,round,serverNow,localNow}: {
  samples:BtcProxyObservation[];anchorSecond:number|null;round:BtcProxyRound|null;serverNow:number;localNow:number;
}) {
  if(anchorSecond===null||!samples.length) return <div className="instrument-chart-body flex items-center justify-center px-4 py-8 text-center text-sm text-muted-foreground"><p>Waiting for fresh, independently observed exchange trade snapshots. No invented chart data.</p></div>;
  const W=600,H=190,PAD=12;
  const start=anchorSecond-59_000,end=anchorSecond+1000;
  const x=(t:number)=>PAD+(t-start)/(end-start)*(W-2*PAD);
  const sampleValues=samples.map(s=>s.median);
  const values=sampleValues.concat(round?[round.target]:[]);
  const low=Math.min(...values),high=Math.max(...values),padding=Math.max((high-low)*.06,high*.00005,0.05);
  const min=low-padding,max=high+padding;
  const y=(v:number)=>PAD+(max-v)/(max-min)*(H-2*PAD);
  // Clock conversion is only a visual guide to the scheduled final minute.
  // It cannot reclassify browser exchange samples as official index samples.
  const finalStartLocal=round?round.windowEnd-60_000-(serverNow-localNow):null;
  const finalEndLocal=round?round.windowEnd-(serverNow-localNow):null;
  const shadeLeft=finalStartLocal===null?null:Math.max(start,finalStartLocal);
  const shadeRight=finalEndLocal===null?null:Math.min(end,finalEndLocal);
  const path=samples.map((s,i)=>`${i>0&&s.second-samples[i-1]!.second===1000?"L":"M"}${x(s.observedAt)},${y(s.median)}`).join(" ");
  return <figure className="space-y-1" aria-label="BTC spot proxy chart evidence">
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-w-full rounded border border-border" role="img" aria-label="Sampled exchange last-trade median, with unconnected gaps and a verified target when available">
      {shadeLeft!==null&&shadeRight!==null&&shadeRight>shadeLeft&&<rect data-final-minute-zone x={x(shadeLeft)} y={PAD} width={x(shadeRight)-x(shadeLeft)} height={H-2*PAD} className="fill-wa/15"/>}
      {[low,(low+high)/2,high].filter((v,i,a)=>a.indexOf(v)===i).map(v=><line key={v} x1={PAD} x2={W-PAD} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray="2 4" vectorEffect="non-scaling-stroke"/>)}
      {round&&<line data-proxy-target-line x1={PAD} x2={W-PAD} y1={y(round.target)} y2={y(round.target)} strokeDasharray="5 4" className="stroke-foreground" vectorEffect="non-scaling-stroke"/>}
      <path data-proxy-observed-path d={path} className="stroke-chart-2" fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>
      {samples.map(sample=><circle key={sample.second} cx={x(sample.observedAt)} cy={y(sample.median)} r={2.4} className="fill-chart-2">
        <title>{`${utc(sample.observedAt)} · ${fmtUsd(sample.median,2)} · ${sample.trades.map(t=>t.source).join(", ")} · ${sample.repeatedVenues.length} repeated source${sample.repeatedVenues.length===1?"":"s"}`}</title>
      </circle>)}
    </svg>
    <figcaption className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground"><span>{utc(start)}–{utc(end-1000)}</span><span>Observed range {fmtUsd(Math.min(...sampleValues),2)}–{fmtUsd(Math.max(...sampleValues),2)}</span></figcaption>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span><span className="mr-1 inline-block h-0.5 w-3 align-middle bg-chart-2" aria-hidden="true"/>Observed trade composite</span>
      {round&&<span><span className="mr-1 inline-block h-0 w-3 align-middle border-t border-dashed border-foreground" aria-hidden="true"/>Locked contract target</span>}
      {round&&<span><span className="mr-1 inline-block h-3 w-3 align-middle bg-wa/20" aria-hidden="true"/>Scheduled final minute (approximate chart timing)</span>}
    </div>
  </figure>;
}

export function BtcSettlementProxy({proxy,market,now,localNow}: {
  proxy:BtcProxyState|undefined;market:MarketView|undefined;now:number;localNow:number;
}) {
  const visible=typeof document!=="undefined"&&document.visibilityState==="visible";
  const candidate=visible?verifiedBtcProxyRound(market,now):null;
  const [lock,setLock]=useState<BtcRoundLock>(null);
  useEffect(()=>{setLock(previous=>advanceBtcRoundLock(previous,candidate,now));},[candidate,now]);
  const round=displayBtcProxyRound(lock,candidate);
  const observed=readBtcProxy(visible?proxy:undefined,localNow);
  const current=observed.current?.median??null;
  const average=observed.average;
  const finalMinute=round!==null&&now>=round.windowEnd-60_000;
  const latest=observed.samples.at(-1);
  const repeatedSamples=observed.samples.filter(s=>s.repeatedVenues.length>0).length;
  return <section className="desk-card space-y-3" aria-label="BTC 60-second rolling exchange proxy">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><p className="desk-label">BTC · research tool</p><h3 className="font-semibold">60-second settlement window &amp; spot proxy</h3></div>
      <span className="instrument-proxy">Exchange proxy, not official BRTI</span>
    </div>
    <p className="text-sm">One snapshot of fresh Bitcoin trades each second, then an equal-weight average of 60 uninterrupted samples. A single price spike can differ from that average. This tracks observed prices; it does not predict the official finish.</p>
    {round?<div className={`rounded-md border p-3 space-y-1 ${finalMinute?"border-wa/60 bg-wa/10":"border-border"}`}>
      <p className="break-all text-xs text-muted-foreground">Verified Kalshi round: {round.ticker}</p>
      <p className="text-sm font-semibold">Locked target: <span className="desk-num">{fmtUsd(round.target,2)}</span></p>
      <p role="timer" aria-live="off" aria-label="Time to scheduled contract close" className="desk-num font-semibold">{fmtClock(round.windowEnd-now)} to scheduled close</p>
      <p className="text-sm">{finalMinute?"Final 60-second averaging window is scheduled now.":`Final averaging window starts in ${fmtClock(round.windowEnd-60_000-now)}.`}</p>
    </div>:<p role="status" className="rounded-md border border-border p-3 text-sm text-muted-foreground">{lock?.conflict?"Conflicting current-round details detected. Target and countdown withheld until the next verified round.":"Waiting for a fresh, verified BTC contract; target and countdown unavailable."}</p>}
    <dl className="grid gap-3 sm:grid-cols-2" aria-label="Research proxy measurements">
      <div className="rounded-md border border-border p-3 min-w-0"><dt className="text-xs text-muted-foreground">Current exchange trade composite · proxy</dt><dd className="desk-num font-semibold break-words">{current===null?"Unavailable":fmtUsd(current,2)}</dd><dt className="mt-1 text-xs text-muted-foreground">Distance from locked target</dt><dd className="desk-num text-sm break-words">{distance(current,round)}</dd></div>
      <div className="rounded-md border border-border p-3 min-w-0"><dt className="text-xs text-muted-foreground">60-second equal-weight average · proxy</dt><dd className="desk-num font-semibold break-words">{average===null?"Unavailable":fmtUsd(average,2)}</dd><dt className="mt-1 text-xs text-muted-foreground">Average distance from locked target</dt><dd className="desk-num text-sm break-words">{distance(average,round)}</dd></div>
    </dl>
    <div className="space-y-1">
      <p className="text-sm font-medium">{observed.samples.length}/60 retained valid one-second samples {average===null?"· waiting for continuous fresh evidence":"· complete sequence"}</p>
      <div className="h-2 rounded bg-muted overflow-hidden" aria-hidden="true"><div className="h-full rounded bg-chart-2" style={{width:`${observed.samples.length/60*100}%`}}/></div>
      <p className="text-xs text-muted-foreground">{repeatedSamples} samples reused at least one still-fresh prior trade. These are timed snapshots, not 60 separate new trade events. Missing or stale seconds are never filled.</p>
      {current===null&&<p className="text-xs text-wa">Current trade evidence unavailable; any chart points are prior observed snapshots only.</p>}
    </div>
    <ProxyChart samples={observed.samples} anchorSecond={observed.anchorSecond} round={round} serverNow={now} localNow={localNow}/>
    <details className="rounded-md border border-border px-3 py-1">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">Pro desk mechanics &amp; sample evidence</summary>
      <p className="text-sm text-muted-foreground">Official KXBTC15M settlement uses the final 60 one-second readings of CF Benchmarks' Bitcoin Real-Time Index, averaged and compared to its locked target. Equality qualifies as YES for this inclusive rule. Horizon does not license or reconstruct BRTI here: the proxy uses latest positive trade prints, not order-book midpoints or the official index weighting, from the existing Coinbase and Kraken streams, optionally Bitstamp. Each used trade must be within the existing four-second freshness limit, and the same exchange disagreement check applies.</p>
      {latest?<div className="mt-2 space-y-1 text-xs">
        <p>Latest retained sample: <time dateTime={new Date(latest.observedAt).toISOString()}>{utcPrecise(latest.observedAt)}</time> · {fmtUsd(latest.median,2)}</p>
        <ul className="space-y-1">{latest.trades.map(t=><li key={t.source} className="break-words"><strong>{t.source}</strong> · {fmtUsd(t.price,2)} · trade {t.tradeId} · event {utcPrecise(t.eventAt)} · received {utcPrecise(t.receivedAt)} · {(latest.observedAt-t.eventAt).toFixed(1)}ms old at sample{latest.repeatedVenues.includes(t.source)?" · reused still-fresh trade":""}</li>)}</ul>
      </div>:<p className="mt-2 text-xs text-muted-foreground">No retained sample evidence yet.</p>}
      <p className="mt-2 text-xs text-muted-foreground">Browser sample timing is local; countdown uses Horizon's existing server-adjusted clock. Shading is illustrative, not proof of official index sample alignment.</p>
      <p className="mt-1 text-xs"><a className="inline-flex min-h-11 items-center underline" href="https://www.cfbenchmarks.com/data/indices/brti" target="_blank" rel="noreferrer">CF Benchmarks BRTI methodology</a></p>
    </details>
    <p className="text-xs text-muted-foreground">Research only. This is neither a signal nor an official settlement value. No orders or automatic decisions.</p>
  </section>;
}
