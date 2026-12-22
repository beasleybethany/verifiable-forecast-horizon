import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach,expect,it,vi } from "vitest";
import { getPublicMarketFavorite } from "@/lib/desk-data.functions";
import { benchmarkCashflow,benchmarkCsv } from "@/lib/desk/benchmark-readout";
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
