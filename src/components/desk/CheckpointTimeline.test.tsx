import {cleanup,render,screen,within} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {afterEach,expect,it,vi} from "vitest";
import type {PublicRecord} from "@/lib/desk/public-research";
import {getPublicAssetCheckpoints} from "@/lib/desk-data.functions";
import {CheckpointTimeline} from "./CheckpointTimeline";

vi.mock("@/lib/desk-data.functions",()=>({getPublicAssetCheckpoints:vi.fn()}));
afterEach(()=>{cleanup();vi.resetAllMocks()});
const end=Date.parse("2026-12-21T16:15:00Z"),now=end-7*60_000;
function row(ticker:string,close:number,values:Partial<PublicRecord>={}):PublicRecord {
 const start=close-900_000;
 return {
  id:ticker,asset:"BTC",kind:"prediction",ticker,minute:3,window_start:new Date(start).toISOString(),window_end:new Date(close).toISOString(),
  scheduled_at:new Date(start+180_000).toISOString(),captured_at:new Date(start+213_100).toISOString(),missed:true,signal:"NO SIGNAL",
  official_result:"PENDING",official_direction:null,direction:null,settled_at:null,net_pnl:null,side:null,entry_price:null,
  fees:null,reference:null,spot:null,probability:null,edge:null,yes_ask:null,no_ask:null,rules_sha256:null,model_version:"none",inputs:null,...values,
 };
}
function view(asset:"BTC"|"GOLD"="BTC") {
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><CheckpointTimeline asset={asset} now={now} marketOnly={asset==="GOLD"}/></QueryClientProvider>);
}
it("uses current stored evidence through a quote outage and keeps prior results separate",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end), row("CLOSED",end-900_000,{missed:false,direction:"DOWN",official_result:"NO",official_direction:"DOWN"}),
  row("NOT-BTC",end,{asset:"ETH"}), row("NOT-MODEL",end,{kind:"paper"}),
 ]);
 view();
 const current=await screen.findByRole("region",{name:"Current window checkpoints"});
 expect(within(current).getByText(/CURRENT/)).toBeVisible();
 expect(within(current).getByText("Missed: outside 5s grace")).toBeVisible();
 expect(within(current).getByText(/\+33\.1s/)).toBeVisible();
 expect(within(current).getByText("No record yet")).toBeVisible();
 expect(within(current).getAllByText("Scheduled")).toHaveLength(2);
 const previous=screen.getByRole("region",{name:"Latest recorded closed window"});
 expect(within(previous).getByText("Scored")).toBeVisible();
 expect(within(previous).getByText("Call: DOWN · Official: DOWN")).toBeVisible();
 expect(screen.queryByText(/NOT-BTC|NOT-MODEL/)).not.toBeInTheDocument();
 expect(getPublicAssetCheckpoints).toHaveBeenCalledWith({data:"BTC"});
});
it("distinguishes unavailable history from a missed checkpoint",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockRejectedValueOnce(new Error("unavailable"));
 view();
 expect(await screen.findByRole("alert")).toHaveTextContent("Checkpoint history unavailable");
 expect(screen.queryByText("Missed: outside 5s grace")).not.toBeInTheDocument();
});
it("does not fetch or imply a model forecast for gold",()=>{
 view("GOLD");
 expect(screen.getByText(/Market data only/)).toBeVisible();
 expect(getPublicAssetCheckpoints).not.toHaveBeenCalled();
});
