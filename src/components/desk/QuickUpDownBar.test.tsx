import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {QuickUpDownBar} from "./QuickUpDownBar";
import type {MarketView} from "@/lib/desk/types";
afterEach(cleanup);
const now=Date.parse("2026-12-22T08:40:00Z");
const market={asset:"BTC",series:"KXBTC15M",ticker:"KXBTC15M-26DEC220345-45",reference:45000,yesAsk:.86,noAsk:.15,fetchedAt:now-500,windowStart:now-600000,windowEnd:now+300000,mappingVerified:true,yesDirection:"UP",status:"active"} as MarketView;
const props={asset:"BTC",market,now,quoteStatus:"Fresh" as const,spotPrice:45100,onReview:vi.fn()};
it("shows real asking prices and opens only price review without claiming settlement outcome",()=>{
 render(<QuickUpDownBar {...props}/>);
 expect(screen.getByRole("button",{name:/Review UP \(YES\).*0.8600/})).toBeEnabled();
 expect(screen.getByRole("button",{name:/Review DOWN \(NO\).*0.1500/})).toBeEnabled();
 expect(screen.getByText(/official settlement can differ/)).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:/Review UP/}));
 expect(props.onReview).toHaveBeenCalledOnce();
});
it("clearly retains same-window price during a cooldown, disabled, and discards on rollover or asset change",()=>{
 const {rerender}=render(<QuickUpDownBar {...props}/>);
 rerender(<QuickUpDownBar {...props} now={now+10000} market={undefined} quoteStatus="Cooling down" spotPrice={null} cooldownNote="HTTP 429 · 18s"/>);
 expect(screen.getByText(/Last seen prices — not current/)).toBeVisible();
 expect(screen.getByRole("button",{name:/UP \(YES\) historical asking price/})).toBeDisabled();
 rerender(<QuickUpDownBar {...props} asset="ETH" market={undefined} quoteStatus="Cooling down" now={now+15000}/>);
 expect(screen.queryByText("$0.86")).not.toBeInTheDocument();
 rerender(<QuickUpDownBar {...props} market={undefined} quoteStatus="Cooling down" now={market.windowEnd}/>);
 expect(screen.queryByText("$0.86")).not.toBeInTheDocument();
});
it("uses verified direction when YES maps down and never colors unverified contracts as an actionable signal",()=>{
 const {rerender}=render(<QuickUpDownBar {...props} market={{...market,yesDirection:"DOWN"}}/>);
 expect(screen.getByRole("button",{name:/Review UP \(NO\)/})).toBeEnabled();
 expect(screen.getByRole("button",{name:/Review DOWN \(YES\)/})).toBeEnabled();
 rerender(<QuickUpDownBar {...props} market={{...market,mappingVerified:false}} quoteStatus="Rules unverified"/>);
 expect(screen.getByRole("button",{name:/YES asking price unavailable/})).toBeDisabled();
 expect(screen.getByRole("button",{name:/NO asking price unavailable/})).toBeDisabled();
});
