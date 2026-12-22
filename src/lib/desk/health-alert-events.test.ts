import {strict as a} from "node:assert";
import {test} from "vitest";
import {checkpointMissEvents,lateSettlementEvents} from "./health-alert-events";
const start=Date.UTC(2026,11,22,10,3), step=900_000, iso=(n:number)=>new Date(n).toISOString();
const rows=(at:number)=>["BTC","ETH","SOL","XRP","DOGE"].map(asset=>({kind:"prediction",minute:3,asset,missed:true,scheduled_at:iso(at)}));
test("two exact consecutive cohorts; absence and captured no-signal are not misses",()=>{
  const now=start+2*step+15_000;
  a.equal(checkpointMissEvents([...rows(start),...rows(start+2*step)],now).length,0);
  a.equal(checkpointMissEvents([...rows(start+step),...rows(start+2*step).slice(1)],now).length,0);
  a.equal(checkpointMissEvents([...rows(start+step),...rows(start+2*step),{...rows(start+2*step)[0]!,missed:false}],now).length,0);
  const first=checkpointMissEvents([...rows(start),...rows(start+step)],now-step)[0];
  a.equal(first?.id,checkpointMissEvents([...rows(start),...rows(start+step),...rows(start+2*step)],now)[0]?.id);
});
test("final official receipt only; no pending, exact threshold or duplicate late alert",()=>{
  const r={ticker:"KXBTC15M-TEST",received_at:iso(start+120_001),result:"YES",rules_sha256:"hash",response:{ticker:"KXBTC15M-TEST",market_type:"binary",status:"finalized",result:"yes",close_time:iso(start)}};
  a.equal(lateSettlementEvents([r,r],start+125_000).length,1);
  a.equal(lateSettlementEvents([r,{...r,received_at:iso(start+120_000)}],start+125_000).length,0);
  a.equal(lateSettlementEvents([{...r, response:{...r.response,status:"determined"}}],start+125_000).length,0);
});
import {pendingSettlementEvents} from "./health-alert-events";
test("pending settlement is distinct from a delayed official receipt",()=>{
 const close=Date.UTC(2026,11,22,10,15);
 const r={ticker:"KXBTC15M-TEST",asset:"BTC",window_end:iso(close),official_result:"PENDING",rules_sha256:"hash"};
 a.equal(pendingSettlementEvents([r,r],close+120001).length,1);
 a.equal(pendingSettlementEvents([r],close+120000).length,0);
 a.equal(pendingSettlementEvents([{...r,official_result:"YES"}],close+120001).length,0);
});
