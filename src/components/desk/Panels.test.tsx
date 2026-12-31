import {cleanup, render, screen, fireEvent} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {DecisionBanner, MarketSizingCard} from "./Panels";
import {DEFAULT_CONFIG, NO_GUARDS, forecast} from "@/lib/desk/forecast";
afterEach(cleanup);
const f=forecast({market:null, now:Date.now(), config:DEFAULT_CONFIG,guards:NO_GUARDS,live:{healthy:false,median:null,feedsLive:0,spreadPct:null,bars:[]}});
it("provides a 44px effective label for preview and 44px numeric inputs",()=>{
 const onPreview=vi.fn();
 render(<DecisionBanner f={f} market={undefined} preview={false} onPreview={onPreview}/>);
 const box=screen.getByRole("checkbox",{name:"Research Preview Mode"});
 expect(box.closest("label")).toHaveClass("min-h-11","min-w-11");
 fireEvent.click(box);
 expect(onPreview).toHaveBeenCalledWith(true);
 render(<MarketSizingCard market={undefined} f={f} manual="" bankroll="100" onManual={()=>{}} onBankroll={()=>{}}/>);
 expect(screen.getByLabelText("Manual YES price (cents)")).toHaveClass("min-h-11");
 expect(screen.getByLabelText("Bankroll ($)")).toHaveClass("min-h-11");
});
