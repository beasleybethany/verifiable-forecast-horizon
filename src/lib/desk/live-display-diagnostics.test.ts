import { expect, it } from "vitest";
import { liveFeedSummary, displayedQuoteAge, missingEdgeHint, explainRecordedLiveReason, cooldownDetail } from "./live-display-diagnostics";
import type { SpotView } from "@/hooks/useSpotFeeds";
import type { ForecastResult } from "./forecast";
const spot = {healthy:true,feedsLive:2,feedsTotal:3,spreadPct:.001,sources:[{source:"coinbase",live:true},{source:"kraken",live:true}]} as unknown as SpotView;
it("distinguishes supplementary unavailability without asserting a disconnected socket",()=>{
 expect(liveFeedSummary(spot)).toContain("Bitstamp (supplementary) has no recorded event");
 expect(liveFeedSummary(spot)).toContain("2/3 live");
 expect(liveFeedSummary(spot)).toContain("0.001%");
});
it("does not change the engine blocker or speculate about supplementary data",()=>{
 const f={gate:"feed",reason:"Spot feed stale or incomplete"} as ForecastResult;
 expect(explainRecordedLiveReason(f,spot)).toBe(f.reason);
 expect(explainRecordedLiveReason(f,{...spot,sources:spot.sources.slice(0,1)})).toContain("Kraken has no recorded event");
 expect(explainRecordedLiveReason({...f,reason:"Kalshi market quote older than four seconds"},spot)).toBe("Kalshi market quote older than four seconds");
});
it("does not expose a negative or future age and distinguishes missing edge states",()=>{
 expect(displayedQuoteAge(7000,1000)).toBe(" (6s old)");
 expect(displayedQuoteAge(1000,7000)).toBe("");
 expect(missingEdgeHint("commodity",false,undefined)).toBe("Market data only");
 expect(missingEdgeHint("crypto",false,undefined)).toBe("No current verified quote");
});

it("counts down from the observed deadline without treating expiry as a fresh quote",()=>{
  expect(cooldownDetail(10000,30000,22500)).toBe("HTTP 429 · retry window in 18s");
  expect(cooldownDetail(10000,30000,40000)).toContain("awaiting a verified quote");
  expect(cooldownDetail(10000,30000,9999)).toContain("retry time unavailable");
  expect(cooldownDetail(undefined,30000,40000)).toContain("retry time unavailable");
  expect(cooldownDetail(10000,0,11000)).toBe("");
});

it("identifies the verified candle input shortage instead of misblaming live exchange feeds",()=>{
 const f={gate:"feed",reason:"Data quality LOW — stale, incomplete or disagreeing exchange feeds"} as ForecastResult;
 const live={healthy:true,median:100,feedsLive:2,spreadPct:.001,bars:[]};
 const reason=explainRecordedLiveReason(f,spot,live);
 expect(reason).toContain("0/61 usable");
 expect(reason).not.toContain("Bitstamp");
 expect(missingEdgeHint("crypto",true,f,spot,live)).toBe(reason);
});
it("names exact reported age and limit without using a supplementary venue as a blocker",()=>{
 const f={gate:"feed",reason:"Spot feed stale or incomplete"} as ForecastResult;
 const reason=explainRecordedLiveReason(f,{...spot,sources:[{source:"coinbase",live:true},{source:"kraken",live:false,ageMs:4500,latencyMs:500}]} as unknown as SpotView);
 expect(reason).toContain("Kraken not fresh; event 5.0s old (limit 4s)");
 expect(reason).not.toContain("Bitstamp");
});
