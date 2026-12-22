import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, forecast, NO_GUARDS, type ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { ContractsTable } from "./ContractsTable";

afterEach(cleanup);
const now = Date.parse("2026-12-21T17:25:00Z");
const market = {
  asset:"BTC", ticker:"TEST-CONTRACT", title:"BTC", rulesSha256:"test", reference:100, yesDirection:"DOWN", mappingVerified:true, status:"active",
  windowStart:now-600_000, windowEnd:now+300_000, fetchedAt:now-500, yesAsk:.68, noAsk:.38,
} as MarketView;
const idle=forecast({ market:null, now, config:DEFAULT_CONFIG, guards:NO_GUARDS,
  live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]} });
const f = {...idle,gate:null,quality:"HIGH",pYes:.31,side:"NO",signal:"ENTER NO",modelValidated:true,netEdge:.12,noCost:.38,noFee:.02,extraCost:.01,inTargetWindow:true} satisfies ForecastResult;

it("keeps snapshot asks during cooldown without showing an actionable direction or edge",()=>{
  render(<ContractsTable markets={[market]} forecasts={{BTC:f}} quotesUsable={false} now={now} selected="BTC" onSelect={()=>{}}/>);
  expect(screen.getByText("Snapshot only")).toBeVisible();
  expect(screen.getByText("Not a current quote")).toBeVisible();
  expect(screen.getByText("38¢")).toBeVisible();
  expect(screen.queryByText(/simulate/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/12.0%/)).not.toBeInTheDocument();
});

it("applies the same cost cap as the decision card and exposes a native asset button",()=>{
  const onSelect=vi.fn();
  const props={markets:[market],quotesUsable:true,now,selected:"ETH",onSelect} as const;
  const {rerender}=render(<ContractsTable {...props} forecasts={{BTC:f}}/>);
  expect(screen.getByText("Up · simulate NO")).toBeVisible();
  const row=screen.getByRole("row",{name:/TEST-CONTRACT/});
  const button=within(row).getByRole("button",{name:"TEST-CONTRACT",pressed:false});
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledWith("BTC");
  rerender(<ContractsTable {...props} selected="BTC" forecasts={{BTC:{...f,noFee:.7}}}/>);
  expect(screen.getByRole("button",{name:"TEST-CONTRACT",pressed:true})).toBeVisible();
  expect(screen.queryByText(/simulate/i)).not.toBeInTheDocument();
});

it("uses beginner labels and distinguishes absent rounds from missing data", () => {
  const props = { markets: [], forecasts: {}, now, selected: "BTC" as const, onSelect: () => {} };
  const { rerender } = render(<ContractsTable {...props} quotesUsable={true} />);
  expect(screen.getByRole("heading", { name: "Open Kalshi Rounds" })).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Cost for YES" })).toBeVisible();
  expect(screen.getByRole("columnheader", { name: "Estimated Edge (after costs)" })).toBeVisible();
  expect(screen.getByText("No active rounds found right now.")).toBeVisible();
  rerender(<ContractsTable {...props} quotesUsable={true} emptyEvidenceKnown={false} />);
  expect(screen.queryByText("No active rounds found right now.")).not.toBeInTheDocument();
  expect(screen.getByText("Round information is unavailable right now. Waiting for a fresh update.")).toBeVisible();
  rerender(<ContractsTable {...props} quotesUsable={false} />);
  expect(screen.queryByText("No active rounds found right now.")).not.toBeInTheDocument();
  expect(screen.getByText("Round information is unavailable right now. Waiting for a fresh update.")).toBeVisible();
});
