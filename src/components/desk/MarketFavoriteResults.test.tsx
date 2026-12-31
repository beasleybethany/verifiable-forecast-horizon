import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach,expect,it,vi } from "vitest";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { benchmarkAssetCoverage,benchmarkAttribution,benchmarkCashflow,benchmarkCsv } from "@/lib/desk/benchmark-readout";
import { MarketFavoriteResults } from "./MarketFavoriteResults";

vi.mock("@/lib/desk-data.functions",()=>({getPublicMarketFavorite:vi.fn()}));
afterEach(()=>{cleanup();vi.resetAllMocks()});
const rows=Array.from({length:43},(_,i)=>{
  const won=i<31, cost=i===42?7998:7991;
  return {asset:"BTC",series:"KXBTC15M",ticker:`KXBTC15M-TEST-${i}`,
    window_end:new Date(Date.UTC(2026,11,21,0,15*i)).toISOString(),quote_at:"2026-12-21T00:00:00Z",
    skip_reason:null,side:"YES",ask_units:cost-100,fee_units:100,official_result:won?"YES":"NO",pnl_units:(won?10000:0)-cost};
});

it("shows the same signed, exact loss on both views for the 43-settlement ledger total",async()=>{
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({active:true,rows});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MarketFavoriteResults compact/><MarketFavoriteResults/></QueryClientProvider>);
  const home=screen.getByRole("region",{name:"Market-favorite results"});
  const results=screen.getByRole("region",{name:"Market-favorite paper benchmark"});
  expect(await within(home).findByText("−$3.3620")).toBeVisible();
  expect(within(results).getByText("−$3.3620")).toBeVisible();
  for (const section of [home,results]) expect(within(section).getByText(/Simulated loss/)).toBeVisible();
  expect(within(results).getByText(/\$31\.00 gross payout − \$34\.362/)).toBeVisible();
  expect(within(results).getByRole("button",{name:"Export market-favorite CSV"})).toBeEnabled();
});

it("recomputes the ledger and exports numeric negative values without treating skipped rows as trades",()=>{
  expect(benchmarkCashflow(rows,43)).toEqual({payout:310000,cost:343620});
  const skip = {...rows[0]!,ticker:"=external()",side:null,ask_units:null,fee_units:null,official_result:null,pnl_units:null,skip_reason:"private raw reason"};
  const [header, loss, skipped]=benchmarkCsv([rows[42]!,skip]).split("\r\n");
  expect(header).toContain("recomputed_net_usd,recorded_net_usd,reconciliation");
  expect(loss).toContain(',0.0000,-0.7998,-0.7998,"match"');
  expect(skipped).toContain('"\'=external()"');
  expect(skipped).toContain('"Other recorded reason"');
  expect(skipped).not.toContain("private raw reason");
  expect(benchmarkCashflow([{...rows[42]!,pnl_units:7998}],1)).toBeNull();
});


it("groups skips by window without counting them in signed averages", async () => {
  const skip = { ...rows[0]!, asset: "ETH", series: "KXETH15M", ticker: "ETH-TEST",
    side: null, official_result: null, pnl_units: null, ask_units: null, fee_units: null,
    skip_reason: "Two valid bid/ask pairs were not available" };
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({ active: true, rows: [rows[0]!, skip] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MarketFavoriteResults /></QueryClientProvider>);
  const disclosure = await screen.findByText("+ 1 skipped");
  const reason = screen.getByText("Skipped: Incomplete bid and ask prices");
  expect(reason).not.toBeVisible();
  expect(within(screen.getByLabelText("Average simulated result after costs")).getByText("+$0.2009")).toBeVisible();
  fireEvent.click(disclosure);
  expect(reason).toBeVisible();
});

it("attributes costs and groups simultaneous outcomes without inventing fill slippage",()=>{
  const a={...rows[0]!,window_end:"2026-12-21T00:15:00Z",series:"A",ask_units:6000,fee_units:200,yes_bid_units:5800,pnl_units:3800};
  const b={...rows[0]!,window_end:"2026-12-21T00:15:00Z",series:"B",ask_units:9000,fee_units:100,yes_bid_units:8800,official_result:"NO",pnl_units:-9100};
  const c={...a,window_end:"2026-12-21T00:30:00Z"};
  expect(benchmarkAttribution([c,b,a],3)).toMatchObject({payout:20000,ask:21000,fees:500,net:-1500,beforeFee:-1000,midpointGross:-700,spreadDrag:300,spreadN:3,avgGain:3800,avgLoss:-9100,drawdown:5300,total:{correct:2,n:3},hit30:{correct:2,n:3}});
  expect(benchmarkAttribution([a,{...b,yes_bid_units:null}],2)).toMatchObject({spreadDrag:null,midpointGross:null,spreadN:1});
  expect(benchmarkAttribution([a,a],2)).toBeNull();
  expect(benchmarkAttribution([a,{...b,pnl_units:0}],2)).toBeNull();
});
it("distinguishes recorded skips, incomplete records and simulated entries in the export and coverage",()=>{
  const skip={...rows[0]!,asset:"BNB",side:null,pnl_units:null,official_result:null,skip_reason:"Kalshi quote unavailable or cooling down",ask_units:null,fee_units:null};
  expect(benchmarkAssetCoverage([rows[0]!,skip])).toEqual([{asset:"BNB",checks:1,entries:0,skipped:1,incomplete:0},{asset:"BTC",checks:1,entries:1,skipped:0,incomplete:0}]);
  const csv=benchmarkCsv([rows[0]!,skip]);
  expect(csv).toContain("record_state,check_recorded_utc,yes_bid_usd,no_bid_usd");
  expect(csv).toContain('"recorded_skip"');
  expect(csv).toContain('"settled_simulation"');
});

it("separates catalog coverage, directional wins, net profit and reconciliation in the first readout",async()=>{
  const breakEven={...rows[0]!,ticker:"BREAK",series:"BREAK",ask_units:9900,fee_units:100,pnl_units:0};
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({active:true,rows:[rows[0]!,rows[42]!,breakEven]});
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MarketFavoriteResults/></QueryClientProvider>);
  expect(await screen.findByText(/3 latest recorded checks · 3 settled/)).toBeVisible();
  expect(screen.getByText("12 of 21 listed series have scheduled benchmark checks. The remaining 9 are market observations only; absent results are not losses.")).toBeVisible();
  expect(screen.getByText("1 positive net · 1 negative net · 1 break-even after estimated fees.")).toBeVisible();
  expect(screen.getByText("Correct favorite direction: 2/3 (66.7%). Directional correctness is not profitability.")).toBeVisible();
  expect(screen.getByText("3/3 settled records independently reconciled from saved asks, fees and official outcomes.")).toBeVisible();
});
it("labels a mismatched stored total as unreconciled rather than verified performance",async()=>{
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({active:true,rows:[{...rows[0]!,pnl_units:1}]});
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MarketFavoriteResults/></QueryClientProvider>);
  expect(await screen.findByText(/Stored ledger total only/)).toBeVisible();
  expect(screen.queryByText(/settled records independently reconciled/)).not.toBeInTheDocument();
});

it("shows hypothetical direct-member rounding separately from the stored break-even", async () => {
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({active:true,rows:[
    {...rows[0]!,ask_units:9900,fee_units:100,official_result:"YES",pnl_units:0},
  ]});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MarketFavoriteResults/></QueryClientProvider>);
  expect(await screen.findByText(/1 break-even after estimated fees/)).toBeVisible();
  const alternate = within(screen.getByLabelText("Hypothetical direct-member rounding"));
  expect(alternate.getByText("+$0.0093")).toBeVisible();
  expect(alternate.getByText(/Hypothetical fees: \$0\.0007/)).toBeVisible();
  expect(alternate.getByText(/Not actual fills or account charges/)).toBeVisible();
});

it("does not manufacture the parallel figure when a settled row is unreconciled", async () => {
  vi.mocked(getPublicMarketFavorite).mockResolvedValue({active:true,rows:[
    {...rows[0]!,pnl_units:1},
  ]});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MarketFavoriteResults/></QueryClientProvider>);
  const alternate = within(await screen.findByLabelText("Hypothetical direct-member rounding"));
  expect(alternate.getByText(/Unavailable: settlement records/)).toBeVisible();
  expect(alternate.queryByText(/Parallel simulated net/)).toBeNull();
});
