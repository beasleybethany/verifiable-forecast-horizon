import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";
import { PaperDecisionSummary } from "./PaperDecisionSummary";

const now=Date.parse("2026-12-21T16:11:00Z");
const market = {status:"active",mappingVerified:true,yesDirection:"UP",windowStart:now-660_000,windowEnd:now+240_000,
 fetchedAt:now-100,reference:90_000,yesAsk:.53,noAsk:.48} as MarketView;
const forecast = {modelValidated:true,gate:null,netEdge:.079,side:"YES",signal:"ENTER YES",inTargetWindow:true,
 yesCost:.53,yesFee:.02,noFee:.02,noCost:.48,extraCost:.01} as ForecastResult;
const render=(overrides:Partial<Parameters<typeof PaperDecisionSummary>[0]>={})=>renderToStaticMarkup(
 <PaperDecisionSummary forecast={forecast} market={market} now={now} live {...overrides} />);
it("states Up, the reason and decision time, and an all-in simulated cost",()=>{
 const html=render();
 for(const k of ["Up · simulate YES","7.9 percentage points","Decision window is open","$0.56","does not place or record"]) expect(html).toContain(k);
});
it("maps NO to Down when YES settles Up",()=>{
 expect(render({forecast:{...forecast,side:"NO",signal:"ENTER NO"}})).toContain("Down · simulate NO");
});
it("does not suggest any entry if live data, validation or the decision mark is missing",()=>{
 for(const state of [
  {market:undefined},{live:false},{market:{...market,fetchedAt:now-4_001}},
  {now:now-150_000,market:{...market,fetchedAt:now-150_100}},
  {forecast:{...forecast,modelValidated:false}},{forecast:{...forecast,netEdge:.05}},
  {forecast:{...forecast,yesCost:.64}},{forecast:{...forecast,yesFee:.47}},
 ]){
  const html=render(state);
  expect(html).toContain("No simulated entry");
  expect(html).not.toContain("1 simulated contract");
 }
});
