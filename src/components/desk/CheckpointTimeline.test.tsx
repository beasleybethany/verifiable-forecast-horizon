import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {afterEach,expect,it,vi} from "vitest";
import type {MarketView} from "@/lib/desk/types";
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
function view(asset:"BTC"|"GOLD"="BTC", market?:MarketView) {
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><CheckpointTimeline asset={asset} market={market} now={now} marketOnly={asset==="GOLD"}/></QueryClientProvider>);
}
it("uses current stored evidence through a quote outage and keeps prior results separate",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end), row("CLOSED",end-900_000,{missed:false,direction:"DOWN",official_result:"NO",official_direction:"DOWN"}),
  row("NOT-BTC",end,{asset:"ETH"}), row("NOT-MODEL",end,{kind:"paper"}),
 ]);
 view();
 const current=await screen.findByRole("region",{name:"Current window checkpoints"});
 expect(within(current).getByText(/CURRENT/)).toBeVisible();
 expect(within(current).getByText(/Stored checkpoint history/)).toBeVisible();
 expect(within(current).getByText("1 of 4 checkpoints have a record for this window.")).toBeVisible();
 expect(screen.getByRole("link",{name:"See BTC Results"})).toHaveAttribute("href","/desk/track-record?asset=BTC");
 expect(within(current).getByText("Missed: outside 5s grace")).toBeVisible();
 expect(within(current).getByText(/\+33\.1s/)).toBeVisible();
 expect(within(current).getByText("No record yet")).toBeVisible();
 expect(within(current).getAllByText("Scheduled")).toHaveLength(2);
 const previous=screen.getByRole("region",{name:"Latest recorded closed window"});
 expect(within(previous).getByText("Scored")).toBeVisible();
 expect(within(previous).getByText("Correct direction")).toBeVisible();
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

const currentMarket = {asset:"BTC",ticker:"CURRENT",status:"open",mappingVerified:true,windowStart:end-900_000,windowEnd:end} as MarketView;

it("does not present overlapping stored windows as one contract, even when the ticker is reused",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([row("REUSED",end),row("REUSED",end+60_000)]);
 view();
 expect(await screen.findByText(/Stored records disagree/)).toBeVisible();
 expect(screen.queryByRole("region",{name:"Current window checkpoints"})).not.toBeInTheDocument();
});

it("uses verified open metadata when stored windows conflict and labels the source",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([row("REUSED",end),row("REUSED",end+60_000)]);
 view("BTC",currentMarket);
 const section=await screen.findByRole("region",{name:"Current window checkpoints"});
 expect(within(section).getByText(/Verified Kalshi contract metadata/)).toBeVisible();
 expect(within(section).getByText("0 of 4 checkpoints have a record for this window.")).toBeVisible();
});

it("does not present a paused or malformed market as a verified current window",async()=>{
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([row("INVALID",end,{window_start:"invalid"})]);
 view("BTC",{...currentMarket,status:"paused"});
 expect(await screen.findByText("No current contract verified or recorded yet.")).toBeVisible();
 expect(screen.getByText("No closed window in the loaded history.")).toBeVisible();
});

it("ignores future or impossible log timestamps, preserves a valid capture, and reports the official result",async()=>{
 const start=end-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end,{captured_at:new Date(now+1000).toISOString()}),
  row("CURRENT",end,{captured_at:"invalid"}),
  row("CURRENT",end,{captured_at:new Date(start+179_000).toISOString()}),
  row("CURRENT",end,{missed:false,spot:100,direction:"UP",captured_at:new Date(start+181_250).toISOString(),official_result:"NO",official_direction:"DOWN"}),
 ]);
 view();
 expect(await screen.findByText("Incorrect direction")).toBeVisible();
 expect(screen.getByText(/1.250s · Within timing window/)).toBeVisible();
 expect(screen.queryByText("Missed: outside 5s grace")).not.toBeInTheDocument();
});

it("does not call unscored directions wins or unknown no-forecast rows captures",async()=>{
 const start=end-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end,{missed:false,direction:"UP",spot:100,captured_at:new Date(start+186_000).toISOString()}),
  row("CURRENT",end,{minute:6,missed:false,scheduled_at:new Date(start+360_000).toISOString(),
    captured_at:new Date(start+362_000).toISOString(),skip_reason:"private diagnostics"}),
 ]);
 view();
 expect(await screen.findByText("Awaiting official result")).toBeVisible();
 expect(screen.getByText(/6.000s · Outside timing window/)).toBeVisible();
 expect(screen.getByText("No specific reason recorded.")).toBeVisible();
 expect(screen.queryByText("private diagnostics")).not.toBeInTheDocument();
 expect(screen.getByText(/History last loaded/)).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Refresh history"}));
 expect(getPublicAssetCheckpoints).toHaveBeenCalledTimes(2);
});
