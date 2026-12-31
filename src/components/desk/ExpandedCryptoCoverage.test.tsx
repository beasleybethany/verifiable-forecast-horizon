import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ASSETS } from "@/lib/desk/assets";
import { ADDITIONAL_SERIES, COVERAGE_GROUP_IDS, COVERAGE_GROUPS, EXPANDED_SERIES } from "@/lib/desk/expanded-coverage";
import { DEFAULT_CONFIG, forecast, NO_GUARDS } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { marketImpliedLean } from "@/lib/desk/observatory-display";
import { CoreAssetForecasts, ExpandedCryptoCoverage } from "./ExpandedCryptoCoverage";

const get=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/desk-data.functions",()=>({getExpandedMarketGroup:get}));
afterEach(()=>{cleanup();get.mockReset();});
const now=Date.parse("2026-12-31T07:01:00Z");
const market={asset:"BTC",ticker:"KXBTC15M-TEST",reference:100,windowStart:now-60_000,windowEnd:now+840_000,fetchedAt:now-1000,mappingVerified:true,yesDirection:"UP",status:"active"} as MarketView;
const idle=forecast({market:null,now,config:DEFAULT_CONFIG,guards:NO_GUARDS,live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]}});
const f={...idle,pUp:.76,pYes:.76,quality:"HIGH" as const};
it("includes all 21 unique single-asset series without expanding the existing paper registry",()=>{
  const all=[...ASSETS,...COVERAGE_GROUP_IDS.flatMap<{series:string}>(id=>COVERAGE_GROUPS[id])];
  expect(all).toHaveLength(21);
  expect(new Set(all.map(a=>a.series)).size).toBe(21);
  expect(ADDITIONAL_SERIES).toHaveLength(9);
  expect(EXPANDED_SERIES).toHaveLength(4);
  expect(ASSETS).toHaveLength(8);
  expect(all.every(a=>!a.series.includes("CRYPTOLEAD")&&!a.series.includes("CRYPTOCOMP"))).toBe(true);
});
it("renders one core card per asset and only a fresh evidence-backed estimate",()=>{
  const select=vi.fn();
  const props={markets:[market],forecasts:{BTC:f},quotesUsable:true,now,onSelect:select};
  const {rerender}=render(<CoreAssetForecasts {...props}/>);
  expect(screen.getAllByRole("article")).toHaveLength(8);
  expect(within(screen.getByRole("article",{name:"BTC"})).getByText("UP · 76.0%")).toBeVisible();
  expect(within(screen.getByRole("article",{name:"BTC"})).getByText(/Research guess only/)).toBeVisible();
  expect(within(screen.getByRole("article",{name:"GOLD"})).getByText(/No independent Horizon model/)).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"BTC"}));expect(select).toHaveBeenCalledWith("BTC");
  rerender(<CoreAssetForecasts {...props} now={now+3001}/>);
  expect(screen.queryByText("UP · 76.0%")).not.toBeInTheDocument();
  expect(screen.getAllByText("WAIT · No estimate")).toHaveLength(8);
});
it("lists all 13 additional assets as WAIT and performs no reads until selected",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  get.mockResolvedValue([{asset:"ADA",series:"KXADA15M",status:"no-current",observedAt:now,ticker:null,reference:null,yesAsk:null,noAsk:null,windowEnd:null,yesDirection:null}]);
  render(<QueryClientProvider client={client}><ExpandedCryptoCoverage now={now} open={true} primaryPaused={false}/></QueryClientProvider>);
  expect(screen.getAllByRole("article")).toHaveLength(13);
  expect(screen.getAllByText("WAIT · No estimate")).toHaveLength(13);
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Check ADA, BCH & TON"}));
  expect(await screen.findByText("No open contract returned")).toBeVisible();
  expect(get).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledWith({data:{group:"crypto"}});
  expect(screen.queryByText(/YES ask/)).not.toBeInTheDocument();
  client.clear();
});

it("shows only a fresh valid two-sided market opinion, never as an independent prediction",()=>{
  expect(marketImpliedLean(.72,.32,"UP",now-4000,now)).toBe("UP · 70.0%");
  expect(marketImpliedLean(.72,.32,"DOWN",now-4000,now)).toBe("DOWN · 70.0%");
  expect(marketImpliedLean(.72,.32,"UP",now-4001,now)).toBeNull();
  expect(marketImpliedLean(.3,.3,"UP",now,now)).toBeNull();
  expect(marketImpliedLean(.72,.32,null,now,now)).toBeNull();
  expect(marketImpliedLean(.72,.32,"UP",now+1,now)).toBeNull();
});

it("shows the full WTI ticker and separately labeled market-implied odds only when the quote is fresh",()=>{
  const oil={...market,asset:"OIL",ticker:"KXWTI15M-26DEC310230-30",reference:80,yesAsk:.72,noAsk:.32} as MarketView;
  const props={markets:[oil],forecasts:{OIL:f},quotesUsable:true,now,onSelect:vi.fn()};
  const {rerender}=render(<CoreAssetForecasts {...props}/>);
  const card=within(screen.getByRole("article",{name:"OIL"}));
  expect(card.getByRole("button",{name:"WTI OIL"})).toBeVisible();
  expect(card.getByText("KXWTI15M-26DEC310230-30")).toHaveClass("break-all");
  expect(card.getAllByText(/Market data only/)).toHaveLength(1);
  expect(card.getByText("WAIT · No estimate")).toBeVisible();
  expect(card.getByText("Kalshi-implied (not a model): UP · 70.0%")).toBeVisible();
  expect(card.queryByText("UP · 76.0%")).not.toBeInTheDocument();
  rerender(<CoreAssetForecasts {...props} now={now+3001}/>);
  expect(card.getByText("WAIT · No estimate")).toBeVisible();
  expect(card.queryByText(/Kalshi-implied/)).not.toBeInTheDocument();
  expect(card.queryByText("KXWTI15M-26DEC310230-30")).not.toBeInTheDocument();
});
