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
 it("does not interpret lack of settled paper entries as profit",async()=>{
  const text=await commandReply(mockAdmin({data:[],error:null}),{name:"results"},now);
  expect(text).toContain("No matching scored automatic paper entries");expect(text).toContain("profit/loss unavailable");
 });
});
