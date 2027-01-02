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
 expect(within(previous).getByText("Correct direction · Kalshi settled NO")).toBeVisible();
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
 expect(await screen.findByText("Incorrect direction · Kalshi settled NO")).toBeVisible();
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
 expect(await screen.findByText("Outcome not recorded; result may be awaiting verification or grading withheld")).toBeVisible();
 expect(screen.queryByText("Awaiting official result")).not.toBeInTheDocument();
 expect(screen.getByText(/6.000s · Outside timing window/)).toBeVisible();
 expect(screen.getByText("No specific reason recorded.")).toBeVisible();
 expect(screen.queryByText("private diagnostics")).not.toBeInTheDocument();
 expect(screen.getByText(/History last loaded/)).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Refresh history"}));
 expect(getPublicAssetCheckpoints).toHaveBeenCalledTimes(2);
});

it("shows saved checkpoint forecasts, grades official outcomes and compares the same contracts", async()=>{
 const oldEnd=end-900_000, start=oldEnd-900_000;
 const fixture = {missed:false,spot:100,rules_sha256:"f".repeat(64),settled_at:new Date(oldEnd+5000).toISOString()};
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("MINUTE-THREE",oldEnd,{...fixture, direction:"UP",probability:.7,yes_ask:.46,no_ask:.57,official_result:"YES",official_direction:"UP",captured_at:new Date(start+181_000).toISOString()}),
  row("MINUTE-SIX",oldEnd,{...fixture,minute:6,direction:"DOWN",probability:.2,yes_ask:.62,no_ask:.43,official_result:"YES",official_direction:"UP",
    scheduled_at:new Date(start+360_000).toISOString(),captured_at:new Date(start+361_000).toISOString()}),
  row("DO-NOT-GRADE",oldEnd,{...fixture,direction:"UP",probability:.7,yes_ask:.46,no_ask:.57,official_result:"PENDING",captured_at:new Date(start+181_000).toISOString()}),
 ]);
 view();
 const score=await screen.findByRole("region",{name:"Checkpoint scorecard"});
 expect(within(score).getByText("1 of 1 graded forecasts correct")).toBeVisible();
 expect(within(score).getByText("0 of 1 graded forecasts correct")).toBeVisible();
 expect(within(score).getByText("Horizon 1/1 · Kalshi favorite 0/1")).toBeVisible();
 expect(within(score).getByText("Horizon 0/1 · Kalshi favorite 1/1")).toBeVisible();
 expect(within(score).getByText("2 forecasts · 1 ungraded · 0 no forecast · 0 missed")).toBeVisible();
});

it("keeps a missed or no-forecast checkpoint out of grades and never uses a later market quote",async()=>{
 const oldEnd=end-900_000, start=oldEnd-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("A-FINAL",oldEnd,{missed:false,spot:100,direction:"UP",probability:.7,official_direction:"UP",official_result:"YES",
    yes_ask:.4,no_ask:.5,rules_sha256:"f".repeat(64),settled_at:new Date(oldEnd+5000).toISOString(),captured_at:new Date(start+181_000).toISOString()}),
  row("B-MISSED",oldEnd,{direction:"UP",probability:.9,official_direction:"UP",official_result:"YES"}),
  row("C-NONE",oldEnd,{missed:false,probability:.99,official_direction:"UP",official_result:"YES"}),
 ]);
 view();
 const last=await screen.findByRole("region",{name:"Latest recorded closed window"});
 expect(within(last).getByText("Horizon estimate: YES 70.0%")).toBeVisible();
 expect(within(last).getByText("Correct direction · Kalshi settled YES")).toBeVisible();
 expect(within(last).queryByText(/Recorded Kalshi midpoint/)).not.toBeInTheDocument();
 const score=screen.getByRole("region",{name:"Checkpoint scorecard"});
 expect(within(score).getByText("1 forecasts · 0 ungraded · 1 no forecast · 1 missed")).toBeVisible();
 expect(within(score).queryByText(/Horizon .*Kalshi favorite/)).not.toBeInTheDocument();
});

it("pages loaded closed contracts by touch and scoped shortcuts without fetching again", async () => {
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("WINDOW-LATEST",end-900_000), row("WINDOW-EARLIER",end-1_800_000),
  row("WINDOW-OLDEST",end-2_700_000), row("UNRELATED",end-900_000,{asset:"ETH"}),
 ]);
 view();
 const nav=await screen.findByRole("group",{name:"Browse closed windows"});
 const older=within(nav).getByRole("button",{name:"Older window"});
 const newer=within(nav).getByRole("button",{name:"Newer window"});
 expect(newer).toBeDisabled();
 fireEvent.click(older);
 expect(within(screen.getByRole("region",{name:"Earlier recorded closed window"})).getByText(/WINDOW-EARLIER/)).toBeVisible();
 fireEvent.keyDown(nav,{key:"["});
 expect(within(screen.getByRole("region",{name:"Earlier recorded closed window"})).getByText(/WINDOW-OLDEST/)).toBeVisible();
 expect(older).toBeDisabled();
 fireEvent.keyDown(nav,{key:"]",ctrlKey:true});
 expect(older).toBeDisabled();
 fireEvent.keyDown(nav,{key:"]"});
 fireEvent.click(newer);
 expect(screen.getByRole("region",{name:"Latest recorded closed window"})).toBeVisible();
 expect(getPublicAssetCheckpoints).toHaveBeenCalledTimes(1);
});

it("shows an on-time call as research and never promotes a late capture as a live call", async () => {
 const open=end-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end,{missed:false, direction:"UP", spot:100, probability:.6, captured_at:new Date(open+180_800).toISOString()}),
  row("CURRENT",end,{minute:6,missed:false, direction:"DOWN", spot:100, probability:.25,
    scheduled_at:new Date(open+360_000).toISOString(),captured_at:new Date(open+366_000).toISOString()}),
 ]);
 view();
 const strip=await screen.findByLabelText("Saved forecasts for the current window");
 expect(within(strip).getByText("Forecast: Up")).toBeVisible();
 expect(within(strip).getByText("Model YES 60.0%")).toBeVisible();
 expect(within(strip).queryByText("Forecast: Down")).not.toBeInTheDocument();
 expect(within(strip).getByText("Late capture")).toBeVisible();
});

it("separates an on-time forecast from a missing estimate, an explicit miss, and a paper trade", async () => {
 const open=end-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end,{missed:false,direction:"DOWN",spot:100,probability:.35,captured_at:new Date(open+180_800).toISOString()}),
  row("CURRENT",end,{minute:6,missed:false,scheduled_at:new Date(open+360_000).toISOString(),
    captured_at:new Date(open+361_000).toISOString(),skip_reason:"Spot feed stale or incomplete"}),
  row("CURRENT",end,{minute:9,scheduled_at:new Date(open+540_000).toISOString(),captured_at:new Date(open+573_000).toISOString()}),
 ]);
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<QueryClientProvider client={client}><CheckpointTimeline asset="BTC" market={currentMarket} now={open+750_000} marketOnly={false}/></QueryClientProvider>);
 const strip=await screen.findByRole("region",{name:"Saved forecasts for the current window"});
 expect(within(strip).getByText("Forecast: Down")).toBeVisible();
 expect(within(strip).getByText("No forecast")).toBeVisible();
 expect(within(strip).getByText("Checkpoint missed")).toBeVisible();
 expect(within(strip).getByText("No saved check")).toBeVisible();
 expect(within(strip).queryByText("No signal")).not.toBeInTheDocument();
 expect(within(strip).getByText("Paper trading is checked separately.")).toBeVisible();
 expect(within(strip).getByRole("link",{name:"See paper trade results"})).toHaveAttribute("href","/desk/track-record?asset=BTC");
});

it("flags frequent recorded misses without counting missing rows as misses",async()=>{
  vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([1,2,3].map((v)=>{
    const close=end-v*900_000, start=close-900_000;
    return row("MISS-"+v,close,{minute:12,scheduled_at:new Date(start+720_000).toISOString(),captured_at:new Date(start+752_000).toISOString()});
  }));
  view();
  const score=await screen.findByRole("region",{name:"Checkpoint scorecard"});
  expect(within(score).getByText("Frequent recorded misses · 3/3")).toBeVisible();
});

it("shows safe recorded feed details only for an actual no-forecast check",async()=>{
 const start=end-900_000;
 vi.mocked(getPublicAssetCheckpoints).mockResolvedValue([
  row("CURRENT",end,{missed:false,captured_at:new Date(start+182_000).toISOString(),skip_reason:"Fresh market or exchange data was missing.",
   feed_faults:[{venue:"kraken",required:true,code:"FEED_STALE",ageMs:43000,ageAtReceiptMs:42500}]}),
 ]);
 view();
 const detail=await screen.findByText("Why data was not fresh");
 fireEvent.click(detail);
 expect(screen.getByText(/Kraken: last trade 43.000s old at capture.*already old when received/)).toBeVisible();
 expect(screen.getByText(/A fast response does not mean a new trade occurred/)).toBeVisible();
});
