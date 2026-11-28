import { describe, expect, it, vi } from "vitest";
import { buildMinuteSignals, minuteBucket, publicMinuteSignals, MINUTE_MS } from "./minute-signals";
import { NO_GUARDS, forecast } from "./forecast";
import type { MarketView } from "./types";
import type { Evidence } from "../spot.server";
vi.mock("./forecast",async (importOriginal)=>{
  const original=await importOriginal<typeof import("./forecast")>();
  return { ...original, forecast:vi.fn() };
});
const start=Date.UTC(2026,10,27,12);
const m={asset:"BTC",ticker:"KXBTC15M-TEST",windowStart:start,windowEnd:start+15*MINUTE_MS,mappingVerified:true,fetchedAt:start+MINUTE_MS} as MarketView;
const g={...NO_GUARDS,feeVerified:true};
function evidence(observedAt:number){return new Map([["BTC",{observedAt,live:{}} as Evidence]]);}
describe("scheduled every-minute snapshots",()=>{
  it("uses UTC minute boundaries",()=>expect(minuteBucket(start+65_123)).toBe(start+MINUTE_MS));
  it("produces an experimental probability outside canonical checkpoints without entering",()=>{
    vi.mocked(forecast).mockReturnValue({pUp:.7,signal:"ENTER YES",modelValidated:true,quality:"HIGH"} as ReturnType<typeof forecast>);
    const rows=buildMinuteSignals([m],evidence(start+MINUTE_MS+1000),{BTC:g},start+MINUTE_MS);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({asset:"BTC",pUp:.7,signal:"NO SIGNAL",researchOnly:true});
    expect(rows.find(x=>x.asset==="GOLD")).toMatchObject({pUp:null,signal:"NO SIGNAL"});
  });
  it("does not score late or stale evidence",()=>{
    expect(buildMinuteSignals([m],evidence(start+2*MINUTE_MS),{BTC:g},start+MINUTE_MS)[0]).toMatchObject({pUp:null,signal:"NO SIGNAL"});
    expect(buildMinuteSignals([m],evidence(start+MINUTE_MS+4001),{BTC:g},start+MINUTE_MS)[0]).toMatchObject({pUp:null,signal:"NO SIGNAL"});
  });
  it("preserves entry gates and refuses unverified fees",()=>{
    const mark=start+3*MINUTE_MS, market={...m,fetchedAt:mark};
    vi.mocked(forecast).mockReturnValue({pUp:.7,signal:"ENTER YES",modelValidated:true,quality:"HIGH"} as ReturnType<typeof forecast>);
    expect(buildMinuteSignals([market],evidence(mark+100),{BTC:g},mark)[0]).toMatchObject({signal:"ENTER YES",researchOnly:false});
    expect(buildMinuteSignals([market],evidence(mark+100),{BTC:NO_GUARDS},mark)[0]).toMatchObject({signal:"NO SIGNAL"});
  });
  it("projects only known fields and expires old snapshots",()=>{
    const at=start+MINUTE_MS;
    vi.mocked(forecast).mockReturnValue({pUp:.7,signal:"NO SIGNAL",modelValidated:false,quality:"HIGH"} as ReturnType<typeof forecast>);
    const row={...buildMinuteSignals([m],evidence(at+100),{BTC:g},at)[0]!,private:"secret"};
    const steps={result:{minuteSignals:[row]}};
    const fresh=publicMinuteSignals(steps,at+1000);
    expect(fresh[0]).not.toHaveProperty("private");
    expect(publicMinuteSignals(steps,at+90_000)[0]).toMatchObject({pUp:null,signal:"NO SIGNAL"});
    expect(publicMinuteSignals({result:{minuteSignals:[row,row]}},at+1000)).toEqual([]);
    expect(publicMinuteSignals({},at+1000)).toEqual([]);
  });
});
