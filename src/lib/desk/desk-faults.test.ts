import { describe, expect, it } from "vitest";
import { observedDeskFaults, sortObservedFaults, DISPLAY_FAULT_ORDER, type DiagnosticFault } from "./desk-faults";
import type { ForecastResult } from "./forecast";
import type { SpotView } from "@/hooks/useSpotFeeds";

describe("diagnostic display priority independent of entry decisions",()=>{
  it("sorts every defined code while preserving distinct same-code venues",()=>{
    const values=DISPLAY_FAULT_ORDER.map(code=>({code,message:code})).reverse();
    expect(sortObservedFaults(values).map(f=>f.code)).toEqual(DISPLAY_FAULT_ORDER);
    const same:DiagnosticFault[]=[{code:"FEED_MISSING",message:"Coinbase"},{code:"FEED_MISSING",message:"Kraken"}];
    expect(sortObservedFaults(same)).toEqual(same);
  });
  it("reports simultaneous cooldown, required feed failure and exact threshold spread without making Bitstamp a gate",()=>{
    const forecast={gate:"feed",reason:"Spot feed stale or incomplete",secondsLeft:0,side:null} as ForecastResult;
    const spot={feedsLive:2,feedsTotal:3,spreadPct:.15,sources:[{source:"coinbase",live:true},{source:"bitstamp",live:true}]} as unknown as SpotView;
    const faults=observedDeskFaults({now:10000,cooldownNote:"HTTP 429 · retry window in 18s",healthySnapshot:false,market:undefined,forecast,spot,guards:undefined,guardEvidenceAvailable:false,marketOnly:false});
    expect(faults.map(f=>f.code)).toEqual(["KALSHI_COOLDOWN","SNAPSHOT_UNAVAILABLE","FEED_MISSING","FEED_DISAGREEMENT","MODEL_GUARDS_UNAVAILABLE"]);
    expect(faults.some(f=>f.message.includes("Kraken"))).toBe(true);
    expect(faults.some(f=>f.message.includes("Bitstamp"))).toBe(false);
    expect(forecast.reason).toBe("Spot feed stale or incomplete");
  });
  it("exposes unavailable required venue evidence even when the decision headline is quote cooldown",()=>{
    const forecast={gate:"rules",reason:"No verified market",secondsLeft:0,side:null} as ForecastResult;
    const faults=observedDeskFaults({now:10000,cooldownNote:"HTTP 429",healthySnapshot:true,market:undefined,forecast,spot:undefined,guards:undefined,guardEvidenceAvailable:false,marketOnly:false});
    expect(faults.map(v=>v.code)).toEqual(["KALSHI_COOLDOWN","SNAPSHOT_UNAVAILABLE","FEED_EVIDENCE_UNAVAILABLE","MODEL_GUARDS_UNAVAILABLE"]);
    expect(faults.find(v=>v.code==="FEED_EVIDENCE_UNAVAILABLE")?.message).toContain("Coinbase or Kraken");
    expect(forecast.reason).toBe("No verified market");
  });
  it("does not invent model or feed faults for commodity-only data",()=>{
    const faults=observedDeskFaults({now:10000,cooldownNote:"",healthySnapshot:false,market:undefined,forecast:{gate:"rules"} as ForecastResult,spot:undefined,guards:undefined,guardEvidenceAvailable:false,marketOnly:true});
    expect(faults.map(f=>f.code)).toEqual(["SNAPSHOT_UNAVAILABLE"]);
  });
});
