import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, forecast, NO_GUARDS } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { CurrentDecision, currentContract, lastVerifiedRound } from "./CurrentDecision";

afterEach(cleanup);
const now = Date.parse("2026-12-21T17:25:00Z");
const market = {
  asset:"BTC", ticker:"TEST-CONTRACT", rulesSha256:"a".repeat(64), reference:100, yesDirection:"DOWN", settlementIndex:"Index", mappingVerified:true, status:"active",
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
  expect(screen.getByRole("link",{name:"See Results"})).toHaveAttribute("href","/desk/track-record");
});
it.each(["Stale","Cooling down"] as const)("keeps only clearly labeled last verified round metadata during %s",status=>{
  render(<CurrentDecision {...props} quoteStatus={status} live={false}/>);
  expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
  expect(screen.getByText(props.blocker)).toBeVisible();
  expect(screen.getByText("No estimate doesn’t mean 50/50.")).toBeVisible();
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.getByText("Last verified target")).toBeVisible();
  expect(screen.getByText("Last verified round details only. Open status and prices are not current.")).toBeVisible();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
  expect(currentContract(market,now,status)).toBe(false);
});
it("shows no recommendation if the cost gate or model validation fails",()=>{
  const {rerender}=render(<CurrentDecision {...props} forecast={{...props.forecast,noFee:.7}}/>);
  expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
  expect(screen.getByText(/would exceed/)).toBeVisible();
  rerender(<CurrentDecision {...props} forecast={{...props.forecast,gate:"validation",modelValidated:false}}/>);
  expect(screen.getByText("Unvalidated estimate, not a signal.")).toBeVisible();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});
it("does not label a commodity or preview estimate as an eligible signal",()=>{
  const {rerender}=render(<CurrentDecision {...props} marketOnly/>);
  expect(screen.getByRole("heading",{name:"Market data only"})).toBeVisible();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  rerender(<CurrentDecision {...props} preview/>);
  expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
});

it("expires the displayed contract, quote badge and signal together on the next render", () => {
  const { rerender } = render(<CurrentDecision {...props} />);
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.getByText("Fresh")).toBeVisible();
  expect(screen.getByText("YES 31.0%")).toBeVisible();
  rerender(<CurrentDecision {...props} now={now + 4500} quoteStatus="Stale" live={false} />);
  expect(screen.getByText(/^Stale/)).toBeVisible();
  expect(screen.getByRole("heading", {name:"No signal"})).toBeVisible();
  expect(screen.getByText("Last verified target")).toBeVisible();
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});

it("keeps the canonical reason visible in preview and exits with one tap",()=>{
 const exit=vi.fn();
 render(<CurrentDecision {...props} preview live={false} sharedReason="The last market update is out of date." onReturnLive={exit}/>);
 expect(screen.getByText("The last market update is out of date.")).toBeVisible();
 expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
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

it("shows a clearly unvalidated early direction with reversed mapping and entry opening time",()=>{
  const earlier = now - 240_000;
  render(<CurrentDecision {...props} now={earlier} market={{...market,fetchedAt:earlier-500}}
    forecast={{...props.forecast,gate:"window",signal:"NO SIGNAL",modelValidated:false,inTargetWindow:false,pYes:.31}} />);
  expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
  expect(screen.getByText("UP (NO) · 69.0% estimated")).toBeVisible();
  expect(screen.getByText(/Unvalidated settlement estimate; not a qualified signal\./)).toBeVisible();
  expect(screen.getByText(/Paper-entry checks open at Dec 21, 11:24:30 AM CST \(in 03:30\)/)).toBeVisible();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});

it("does not turn a balanced or missing estimate into a direction",()=>{
  const {rerender}=render(<CurrentDecision {...props} forecast={{...props.forecast,pYes:.5,gate:"validation",modelValidated:false}}/>);
  expect(screen.getByText("No clear direction · 50.0% UP")).toBeVisible();
  rerender(<CurrentDecision {...props} forecast={{...props.forecast,pYes:.8}} now={now+4500}/>);
  expect(screen.getByText("Direction unavailable")).toBeVisible();
  expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
  expect(screen.queryByText(/DOWN \(YES\) ·/)).not.toBeInTheDocument();
});

it("separates a probability direction from the qualified cost-adjusted side",()=>{
  render(<CurrentDecision {...props} forecast={{...props.forecast,pYes:.65}}/>);
  expect(screen.getByText("DOWN (YES) · 65.0% estimated")).toBeVisible();
  expect(screen.getByRole("heading",{name:"Up · simulate NO"})).toBeVisible();
  expect(screen.getByText("Settlement probability, not a cost-adjusted paper entry.")).toBeVisible();
});

it("estimates the expected settlement against the target, not the most recent price movement",()=>{
  render(<CurrentDecision {...props} market={{...market,yesDirection:"UP"}} forecast={{...props.forecast,pYes:.23,gate:"validation",modelValidated:false,signal:"NO SIGNAL"}} />);
  expect(screen.getByText("Research guess only")).toBeVisible();
  expect(screen.getByText("DOWN (NO) · 77.0% estimated")).toBeVisible();
  expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
});

it("shows direction-mapped asking prices without requiring an eligible entry and hides them on stale quotes",()=>{
  const {rerender}=render(<CurrentDecision {...props} forecast={{...props.forecast,gate:"validation",modelValidated:false}}/>);
  expect(screen.getByText("▲ UP (NO)")).toBeVisible();
  expect(screen.getByText("▼ DOWN (YES)")).toBeVisible();
  const prices=screen.getByRole("region",{name:"Current contract prices"});
  expect(prices).toHaveTextContent("$0.3800");
  expect(prices).toHaveTextContent("$0.6800");
  rerender(<CurrentDecision {...props} quoteStatus="Cooling down" live={false}/>);
  expect(prices).toHaveTextContent("Waiting for a fresh, verified two-sided quote");
  expect(prices).not.toHaveTextContent("$0.3800");
});

it("prevents the late unvalidated estimate from being mistaken for a trade signal and expires it at close",()=>{
  const closing = market.windowEnd;
  const {rerender}=render(<CurrentDecision {...props} now={closing-179_000}
    market={{...market,yesDirection:"UP",settlementAvgSec:60,fetchedAt:closing-179_500}}
    forecast={{...props.forecast,pYes:.4,signal:"NO SIGNAL",gate:"window",modelValidated:false,inTargetWindow:false}}/>);
  expect(screen.getByText(/Model not validated. An UP or DOWN guess/)).toBeVisible();
  expect(screen.getByText("Research guess only")).toBeVisible();
  expect(screen.getByText("DOWN (NO) · 60.0% estimated")).toBeVisible();
  expect(screen.getByText(/not a measured win rate/)).toBeVisible();
  expect(screen.getByText(/official final 60-second index average versus the target/)).toBeVisible();
  expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
  rerender(<CurrentDecision {...props} now={closing}
    market={{...market,yesDirection:"UP",settlementAvgSec:60,fetchedAt:closing-500}}
    forecast={{...props.forecast,pYes:.4,signal:"NO SIGNAL",gate:"window",modelValidated:false,inTargetWindow:false}}/>);
  expect(screen.getByText("Direction unavailable")).toBeVisible();
  expect(screen.queryByText("DOWN (NO) · 60.0% estimated")).not.toBeInTheDocument();
});

it("expires last verified metadata at the round boundary even during a quote cooldown",()=>{
  const {rerender}=render(<CurrentDecision {...props} quoteStatus="Cooling down" live={false}/>);
  expect(screen.getByLabelText("Time until scheduled close")).toBeVisible();
  expect(screen.getByText("$100.00")).toBeVisible();
  rerender(<CurrentDecision {...props} now={market.windowEnd} quoteStatus="Cooling down" live={false}/>);
  expect(screen.queryByLabelText("Time until scheduled close")).not.toBeInTheDocument();
  expect(screen.queryByText("$100.00")).not.toBeInTheDocument();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
});
it.each([
  {fetchedAt:market.windowStart-1}, {fetchedAt:now+1}, {rulesSha256:""}, {mappingVerified:false},
  {reference:NaN}, {windowEnd:market.windowEnd+1}, {status:"closed"}, {yesDirection:null},
])("does not display uncertain or wrong-round metadata: %j",patch=>{
  const invalid={...market,...patch} as MarketView;
  expect(lastVerifiedRound(invalid,now,"Cooling down")).toBe(false);
  render(<CurrentDecision {...props} market={invalid} quoteStatus="Cooling down" live={false}/>);
  expect(screen.queryByText("Last verified target")).not.toBeInTheDocument();
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
});

it("shows verified market asking prices even when unrelated spot or model inputs block the estimate",()=>{
  render(<CurrentDecision {...props} quoteStatus="Fresh" live={false} blocker="Spot price evidence unavailable."/>);
  expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
  expect(screen.getByText("Direction unavailable")).toBeVisible();
  expect(screen.getByRole("region",{name:"Current contract prices"})).toHaveTextContent("$0.3800");
  expect(screen.getByRole("region",{name:"Current contract prices"})).toHaveTextContent("$0.6800");
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});

it("preserves metadata after an empty rate-limited response without restoring old asks or estimates",()=>{
  render(<CurrentDecision {...props} market={undefined} lastObservedMarket={market} quoteStatus="Cooling down" live={false}/>);
  expect(screen.getByText("Last verified target")).toBeVisible();
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.getByLabelText("Time until scheduled close")).toBeVisible();
  expect(screen.getByRole("region",{name:"Current contract prices"})).not.toHaveTextContent("$0.3800");
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
});

it("places explicit freshness beside every live price and target, and hides old asks and odds in WAIT",()=>{
  const {container,rerender}=render(<CurrentDecision {...props}/>);
  const field=(name:string)=>container.querySelector(`[data-price-field="${name}"]`)!;
  for (const [name,value] of [["target","$100.00"],["odds","YES 31.0%"],["up","$0.3800"],["down","$0.6800"]] as const) {
    expect(field(name)).toHaveTextContent(value!);
    expect(field(name).querySelector("[data-price-freshness]")).toHaveTextContent("Quote fresh");
  }
  for (const status of ["Stale","Cooling down"] as const) {
    rerender(<CurrentDecision {...props} quoteStatus={status} live={false}/>);
    expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
    expect(field("target")).toHaveTextContent("$100.00");
    expect(field("target").querySelector("[data-price-freshness]")).toHaveTextContent(`Quote ${status.toLowerCase()}`);
    expect(field("odds")).toHaveTextContent("Estimate unavailable");
    expect(field("unavailable").querySelector("[data-price-freshness]")).toHaveTextContent(`Quote ${status.toLowerCase()}`);
    expect(field("up")).toBeNull();
    expect(field("down")).toBeNull();
    expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  }
});

it("explains the WTI market-only state once even when the shared summary repeats its heading",()=>{
  render(<CurrentDecision {...props} asset="OIL" marketOnly sharedReason="Market data only"
    market={{...market,asset:"OIL",ticker:"KXWTI15M-26DEC310230-30"}}/>);
  expect(screen.getAllByText("Market data only")).toHaveLength(1);
  expect(screen.getByText("Horizon doesn’t forecast this asset. It may appear in the separate market-favorite results.")).toBeVisible();
  expect(screen.getByText("KXWTI15M-26DEC310230-30")).toHaveClass("break-all");
  expect(screen.queryByText("YES 31.0%")).not.toBeInTheDocument();
  expect(screen.queryByRole("region",{name:"Current contract prices"})).not.toBeInTheDocument();
  expect(screen.queryByText(/simulate NO/)).not.toBeInTheDocument();
});

it("puts contract target and closing information before the research explanation",()=>{
  render(<CurrentDecision {...props} forecast={{...props.forecast,gate:"validation",modelValidated:false}}/>);
  const facts=screen.getByText("Target",{selector:"dt"});
  const estimate=screen.getByLabelText("Estimated window outcome");
  expect(facts.compareDocumentPosition(estimate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText("Research probability")).toBeVisible();
  expect(screen.getByText("WAIT · No paper entry")).toBeVisible();
  expect(screen.getByText("Research guess only")).toBeVisible();
});

it("displays a verified DOGE target with seven fractional digits and retains WAIT",()=>{
  const target={version:1,exact:"0.0460346",units:"460346",decimals:7,source:"CUSTOM_VERIFIED",comparator:"greater_or_equal"} as const;
  render(<CurrentDecision {...props} asset="DOGE" decimals={5}
    market={{...market,asset:"DOGE",series:"KXDOGE15M",reference:0.0460346,targetReference:target}}
    quoteStatus="Stale" live={false} />);
  expect(screen.getByText("$0.0460346")).toBeVisible();
  expect(screen.getByText("Last verified target")).toBeVisible();
  expect(screen.getByRole("heading",{name:"No signal"})).toBeVisible();
  expect(screen.queryByText(/estimated total/)).not.toBeInTheDocument();
});
