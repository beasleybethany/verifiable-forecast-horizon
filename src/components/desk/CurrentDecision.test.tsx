import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, forecast, NO_GUARDS } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { CurrentDecision, currentContract } from "./CurrentDecision";

afterEach(cleanup);
const now = Date.parse("2026-12-21T17:25:00Z");
const market = {
  asset:"BTC", ticker:"TEST-CONTRACT", reference:100, yesDirection:"DOWN", settlementIndex:"Index", mappingVerified:true, status:"active",
  windowStart:now-600_000, windowEnd:now+300_000, fetchedAt:now-500, yesAsk:.68, noAsk:.38,
} as MarketView;
const idle=forecast({ market:null, now, config:DEFAULT_CONFIG, guards:NO_GUARDS,
  live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]} });
const props={asset:"BTC",decimals:2,market,now,quoteStatus:"Fresh",hasQuote:true,forecast:{...idle,gate:null,pYes:.31,side:"NO",signal:"ENTER NO",modelValidated:true,netEdge:.12,noCost:.38,noFee:.02,extraCost:.01,inTargetWindow:true},
  live:true,preview:false,blocker:"Kalshi quote is out of date.",marketOnly:false,evidence:<p>Underlying feeds</p>} satisfies ComponentProps<typeof CurrentDecision>;
it("unifies an eligible call, Central close, probability, estimated cost and results link",()=>{
  render(<CurrentDecision {...props}/>);
  expect(screen.getByRole("heading",{name:"Up · simulate NO"})).toBeVisible();
  expect(screen.getByText("11:30 AM")).toBeVisible();
  expect(screen.getByText("YES 31.0%")).toBeVisible();
  expect(screen.getByText("1 simulated contract · $0.41 estimated total")).toBeVisible();
  expect(screen.getByRole("link",{name:"See Past Results"})).toHaveAttribute("href","/desk/track-record");
});
it.each(["Stale","Cooling down"] as const)("keeps old quote timestamps but suppresses the target, call and estimate during %s",status=>{
  render(<CurrentDecision {...props} quoteStatus={status} live={false}/>);
  expect(screen.getByRole("heading",{name:"Wait — no signal"})).toBeVisible();
  expect(screen.getByText(props.blocker)).toBeVisible();
  expect(screen.getByText("No estimate doesn’t mean 50/50.")).toBeVisible();
  expect(screen.queryByText("$100.00")).not.toBeInTheDocument();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
  expect(currentContract(market,now,status)).toBe(false);
});
it("shows no recommendation if the cost gate or model validation fails",()=>{
  const {rerender}=render(<CurrentDecision {...props} forecast={{...props.forecast,noFee:.7}}/>);
  expect(screen.getByRole("heading",{name:"Wait — no signal"})).toBeVisible();
  expect(screen.getByText(/would exceed/)).toBeVisible();
  rerender(<CurrentDecision {...props} forecast={{...props.forecast,gate:"validation",modelValidated:false}}/>);
  expect(screen.getByText("Early estimate; not validated and not a signal.")).toBeVisible();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});
it("does not label a commodity or preview estimate as an eligible signal",()=>{
  const {rerender}=render(<CurrentDecision {...props} marketOnly/>);
  expect(screen.getByRole("heading",{name:"Market data only"})).toBeVisible();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  rerender(<CurrentDecision {...props} preview/>);
  expect(screen.getByRole("heading",{name:"Wait — no signal"})).toBeVisible();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
});

it("expires the displayed contract, quote badge and signal together on the next render", () => {
  const { rerender } = render(<CurrentDecision {...props} />);
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.getByText("Fresh")).toBeVisible();
  expect(screen.getByText("YES 31.0%")).toBeVisible();
  rerender(<CurrentDecision {...props} now={now + 4500} quoteStatus="Stale" live={false} />);
  expect(screen.getByText(/^Stale/)).toBeVisible();
  expect(screen.getByRole("heading", {name:"Wait — no signal"})).toBeVisible();
  expect(screen.queryByText("$100.00")).not.toBeInTheDocument();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});

it("keeps the canonical reason visible in preview and exits with one tap",()=>{
 const exit=vi.fn();
 render(<CurrentDecision {...props} preview live={false} sharedReason="The last market update is out of date." onReturnLive={exit}/>);
 expect(screen.getByText("The last market update is out of date.")).toBeVisible();
 expect(screen.getByRole("heading",{name:"Wait — no signal"})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Return to live inputs"}));
 expect(exit).toHaveBeenCalledOnce();
 expect(screen.queryByText(/simulate NO/)).not.toBeInTheDocument();
});

it("permits the Home route to place the exchange review after the chart without changing evidence",()=>{
  const {rerender}=render(<CurrentDecision {...props} />);
  expect(screen.getByText("Review this market on Kalshi")).toBeVisible();
  rerender(<CurrentDecision {...props} showReview={false}/>);
  expect(screen.queryByText("Review this market on Kalshi")).not.toBeInTheDocument();
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.getByText("Fresh")).toBeVisible();
});
