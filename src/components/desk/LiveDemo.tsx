import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PAPER_START_CENTS, paperQuote, paperCost, type PaperSide } from "@/lib/desk/paper-demo";
import type { MarketView } from "@/lib/desk/types";
import type { ForecastResult } from "@/lib/desk/forecast";
import type { AssetId } from "@/lib/desk/assets";

const button = "rounded-lg border border-border px-3 py-2 text-sm hover:bg-secondary disabled:opacity-40";
const field = "rounded-lg border border-border bg-background px-3 py-2 text-sm";
const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function PublicDemo() {
  const [scenario, setScenario] = useState<"example" | "stale">("example");
  const [prob, setProb] = useState(62);
  return <section className="desk-card space-y-4" aria-label="Interactive public demo">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Explore Horizon</h2><span className="text-xs text-wa">TRAINING EXAMPLE / NOT LIVE DATA</span></div>
    <p className="text-sm text-muted-foreground">Try a hypothetical forecast and see how missing evidence suppresses the probability. This exercise does not use real prices, submit orders, or represent measured model performance.</p>
    <div className="flex flex-wrap gap-2"><button className={button} aria-pressed={scenario === "example"} onClick={() => setScenario("example")}>Illustrative estimate</button><button className={button} aria-pressed={scenario === "stale"} onClick={() => setScenario("stale")}>Stale evidence</button></div>
    <label className="grid gap-2 text-sm">Example YES probability: {scenario === "example" ? prob + "%" : "Unavailable"}<input type="range" min={0} max={100} value={prob} disabled={scenario === "stale"} onChange={e => setProb(Number(e.target.value))}/></label>
    {scenario === "example" ? <><div className="flex h-3 overflow-hidden rounded-full bg-secondary" aria-label={"Illustrative YES " + prob + " percent, NO " + (100-prob) + " percent"}><div style={{width: prob+"%", background:"var(--horizon-yes)"}}/><div style={{width: (100-prob)+"%",background:"var(--horizon-no)"}}/></div><div className="flex justify-between text-sm desk-num"><span>YES {prob}%</span><span>NO {100-prob}%</span></div></> : <p role="status" className="text-wa font-semibold">NO SIGNAL / evidence unavailable</p>}
    <div className="flex flex-wrap gap-2"><Link to="/desk/$section" params={{section:"markets"}} className={button}>Explore actual market data</Link><Link to="/desk/$section" params={{section:"prediction-engine"}} className={button}>Explore forecasts</Link><Link to="/desk/$section" params={{section:"owner-administration"}} className={button}>Owner paper terminal</Link></div>
  </section>;
}

type Position = { id: number; ticker: string; side: PaperSide; count: number; entry: number; exit?: number };
type Ledger = { cash: number; positions: Position[]; next: number };
const initial = (): Ledger => ({cash:PAPER_START_CENTS,positions:[],next:1});

export function OwnerPaperDemo({ markets, now, healthy, forecasts }: {markets: MarketView[]; now: number; healthy: boolean; forecasts: Partial<Record<AssetId,ForecastResult>>}) {
  const [ledger,setLedger] = useState<Ledger>(initial);
  const [ticker,setTicker] = useState("");
  const [side,setSide] = useState<PaperSide>("YES");
  const [count,setCount] = useState("1");
  const selected = markets.find(m=>m.ticker===ticker);
  const ask = paperQuote(selected,side,"open",now,healthy);
  const cost = paperCost(ask,Number(count),ledger.cash);
  const f = selected ? forecasts[selected.asset] : undefined;
  const quote = (p: Position) => paperQuote(markets.find(m=>m.ticker===p.ticker),p.side,"close",now,healthy);
  const realized = ledger.positions.reduce((sum,p)=>sum+(p.exit===undefined?0:(p.exit-p.entry)*p.count),0);
  const open = ledger.positions.filter(p=>p.exit===undefined);
  const marks = open.map(p=>({p,bid:quote(p)}));
  const unrealized = marks.every(x=>x.bid!==null) ? marks.reduce((sum,x)=>sum+(x.bid!-x.p.entry)*x.p.count,0) : null;
  function add() {
    if (ask===null || !selected) return;
    setLedger(prev=>{
      const c=paperCost(ask,Number(count),prev.cash);
      if(c===null || prev.positions.filter(p=>p.exit===undefined).length>=5 || prev.positions.length>=200) return prev;
      return {cash:prev.cash-c,next:prev.next+1,positions:[{id:prev.next,ticker:selected.ticker,side,count:Number(count),entry:ask},...prev.positions]};
    });
  }
  function close(id:number) {
    setLedger(prev=>{
      const p=prev.positions.find(x=>x.id===id);
      if(!p || p.exit!==undefined) return prev;
      const bid=quote(p);
      if(bid===null) return prev;
      return {...prev,cash:prev.cash+bid*p.count,positions:prev.positions.map(x=>x.id===id?{...x,exit:bid}:x)};
    });
  }
  return <section className="space-y-4 border-t border-border pt-4" aria-label="Owner live-market paper simulator">
    <h2 className="text-lg font-semibold">Live-market paper simulator</h2>
    <p className="text-xs text-wa">VIRTUAL FUNDS ONLY / NO EXCHANGE ORDERS</p>
    <p className="text-sm text-muted-foreground">Uses fresh verified market quotes from the research feed. Simulated fills use displayed ask and bid, not actual execution. Fees, liquidity and settlement are not simulated. Expired positions remain unpriced. Session only; signing out or reloading clears the ledger.</p>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{[["Virtual cash",money(ledger.cash)],["Realized gross P/L",money(realized)],["Open gross P/L",unrealized===null?"Unavailable":money(unrealized)]].map(([label,value])=><div key={label} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><strong className="desk-num text-lg">{value}</strong></div>)}</div>
    <div className="grid gap-2 sm:grid-cols-3"><label className="grid gap-1 text-xs sm:col-span-3">Market<select className={field} value={ticker} onChange={e=>setTicker(e.target.value)}><option value="">Choose market</option>{markets.filter(m=>/^KX(BTC|ETH|SOL|XRP|DOGE)15M-/.test(m.ticker)).map(m=><option key={m.ticker} value={m.ticker}>{m.ticker}</option>)}</select></label><label className="grid gap-1 text-xs">Side<select className={field} value={side} onChange={e=>setSide(e.target.value as PaperSide)}><option>YES</option><option>NO</option></select></label><label className="grid gap-1 text-xs">Contracts (1-10)<input className={field} type="number" min={1} max={10} value={count} onChange={e=>setCount(e.target.value)}/></label><div className="text-sm">Ask: {ask===null?"Unavailable":money(ask)}<br/>Cost: {cost===null?"Unavailable":money(cost)}</div></div>
    <p className="text-xs text-muted-foreground">Research signal: {healthy && ask!==null && f?.modelValidated && f.quality!=="LOW" ? f.signal : "NO SIGNAL / evidence unavailable"}</p>
    <button className={button} disabled={cost===null || open.length>=5 || ledger.positions.length>=200} onClick={add}>Record hypothetical entry</button>
    <div className="overflow-x-auto"><table className="desk-table w-full"><thead><tr><th>Market / side</th><th>Qty</th><th>Entry</th><th>Bid / exit</th><th>Gross P/L</th><th>Status</th></tr></thead><tbody>{ledger.positions.map(p=>{const mark=p.exit??quote(p);return <tr key={p.id}><td>{p.ticker} {p.side}</td><td>{p.count}</td><td>{money(p.entry)}</td><td>{mark===null?"Unavailable":money(mark)}</td><td>{mark===null?"Unavailable":money((mark-p.entry)*p.count)}</td><td>{p.exit!==undefined?"Closed":<button className={button} disabled={mark===null} onClick={()=>close(p.id)}>Simulate close</button>}</td></tr>})}</tbody></table></div>
    {!ledger.positions.length && <p className="text-xs text-muted-foreground">No simulated positions recorded.</p>}
    <button className={button} onClick={()=>{if(window.confirm("Reset this virtual session and all simulated positions?"))setLedger(initial())}}>Reset virtual session</button>
  </section>;
}
