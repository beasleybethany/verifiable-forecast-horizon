import {describe,it,expect,vi} from "vitest";
import {commandReply} from "./telegram-command-replies.server";
import type {Admin} from "@/lib/desk/server/admin";
const now=Date.UTC(2026,11,28,14);
function mockAdmin(result:unknown){
 const q:Record<string,unknown>={};
 for(const key of ["select","eq","in","lte","gte","gt","lt","order","limit"])q[key]=vi.fn(()=>q);
 q["abortSignal"]=vi.fn(()=>Object.assign(Promise.resolve(result),{maybeSingle:async()=>result}));
 return {from:vi.fn(()=>q)} as unknown as Admin;
}
describe("Telegram read-only research responses",()=>{
 it("shows blocked recorded estimates honestly and exact review-only link",async()=>{
  const admin=mockAdmin({data:{ticker:"KXBTC15M-26DEC280900-00",captured_at:new Date(now-180000).toISOString(),window_end:new Date(now).toISOString(),p_up_baseline:.7,model_validated:false,missed:false},error:null});
  const text=await commandReply(admin,{name:"signal",asset:"BTC"},now);
  expect(text).toContain("unvalidated baseline");expect(text).toContain("WAIT");expect(text).toContain("not a quote or trade instruction");expect(text).toContain("marketTicker=KXBTC15M-26DEC280900-00");
 });
 it("explains the recorded blocker without exposing arbitrary raw error text",async()=>{
  const row={ticker:"KXBTC15M-26DEC280915-15",captured_at:new Date(now-1000).toISOString(),window_end:new Date(now+600000).toISOString(),p_up_baseline:null,model_validated:false,missed:false,gate:"feed",reason:"private provider error"};
  const text=await commandReply(mockAdmin({data:row,error:null}),{name:"signal",asset:"BTC"},now);
  expect(text).toContain("This round is still open.");expect(text).toContain("Required live price evidence was missing, too old, or disagreed.");expect(text).not.toContain("private provider error");
  const quote=await commandReply(mockAdmin({data:{...row,reason:"Kalshi market quote older than four seconds at evidence completion"},error:null}),{name:"signal",asset:"BTC"},now);
  expect(quote).toContain("Kalshi quote was too old");
 });
 it("labels expired rounds and preserves the recorded forecast bounds",async()=>{
  const row={ticker:"KXBTC15M-26DEC280900-00",captured_at:new Date(now-180000).toISOString(),window_end:new Date(now).toISOString(),p_up_baseline:0,model_validated:false,missed:false,gate:"window"};
  const text=await commandReply(mockAdmin({data:row,error:null}),{name:"signal",asset:"BTC"},now);
  expect(text).toContain("This round has already ended.");expect(text).toContain("DOWN · P(UP) 1.0%");expect(text).toContain("outside the paper-entry time window");
  const miss=await commandReply(mockAdmin({data:{...row,missed:true},error:null}),{name:"signal",asset:"BTC"},now);
  expect(miss).toContain("missed its capture deadline");expect(miss).not.toContain("P(UP)");
 });
 it("does not infer a forecast when missing or data unavailable",async()=>{
  expect(await commandReply(mockAdmin({data:null,error:null}),{name:"signal",asset:"ETH"},now)).toContain("no recorded checkpoint");
  expect(await commandReply(mockAdmin({data:null,error:{message:"secret data"}}),{name:"signal"},now)).not.toContain("secret data");
 });
 it("distinguishes absent and missed checkpoints, rejects unexplained duplicates",async()=>{
  const first=now-3600000;
  const a={asset:"BTC",minute:3,window_start:new Date(first).toISOString(),scheduled_at:new Date(first+180000).toISOString(),missed:true};
  const text=await commandReply(mockAdmin({data:[a,a],error:null}),{name:"misses"},now);
  expect(text).toContain("Expected 80; recorded 1; explicit misses 1; absent 79; duplicates 1");
 });
 it("uses the bounded latest worker IDs and distinguishes missing receipts",async()=>{
  const admin=mockAdmin({data:[{task:"paper_checkpoint",started_at:new Date(now-1000).toISOString(),finished_at:null,ok:null}],error:null});
  const text=await commandReply(admin,{name:"status"},now);
  expect(text).toContain("Paper checks: not confirmed complete");
  expect(text).toContain("Historical outcomes: not found among latest 120 worker receipts");
  const from=vi.mocked(admin.from);
  const query=from.mock.results[0]?.value as unknown as {order:ReturnType<typeof vi.fn>;limit:ReturnType<typeof vi.fn>};
  expect(query.order).toHaveBeenCalledWith("id",{ascending:false});
  expect(query.limit).toHaveBeenCalledWith(120);
 });
 it("reads minimal official results, deduplicates and preserves the separate paper P&L",async()=>{
  const row={ticker:"KXBTC15M-X",window_start:new Date(now-900000).toISOString(),minute:3,direction:"UP",official_direction:"UP",official_result:"YES"};
  const paper={ticker:"KXBTC15M-X",window_start:row.window_start,minute:11,side:"YES",signal:"ENTER YES",entry_price:.6,fees:.02,net_pnl:.37,official_result:"YES"};
  const a=mockAdmin({data:[row,row],error:null}), b=mockAdmin({data:[paper],error:null});
  const from=vi.fn().mockImplementationOnce(()=>a.from("records")).mockImplementationOnce(()=>b.from("records"));
  const text=await commandReply({from} as unknown as Admin,{name:"results"},now);
  expect(text).toContain("1 right out of 1");expect(text).toContain("1 scored automatic paper entries: +$0.37");
  const selected=from.mock.results.map(x=>x.value.select.mock.calls[0][0]);
  expect(selected.join(" ")).not.toContain("inputs");
 });
 it("does not let a failed paper lookup erase a verified directional result",async()=>{
  const row={ticker:"KXBTC15M-X",window_start:new Date(now-900000).toISOString(),minute:3,direction:"UP",official_direction:"DOWN",official_result:"NO"};
  const a=mockAdmin({data:[row],error:null}), b=mockAdmin({data:null,error:{message:"private provider error"}});
  const from=vi.fn().mockImplementationOnce(()=>a.from("records")).mockImplementationOnce(()=>b.from("records"));
  const text=await commandReply({from} as unknown as Admin,{name:"results"},now);
  expect(text).toContain("0 right out of 1");expect(text).toContain("Automatic paper result lookup unavailable");expect(text).not.toContain("private provider error");
 });
 it("does not interpret lack of settled paper entries as profit",async()=>{
  const text=await commandReply(mockAdmin({data:[],error:null}),{name:"results"},now);
  expect(text).toContain("No matching scored automatic paper entries");expect(text).toContain("profit/loss unavailable");
 });
});
