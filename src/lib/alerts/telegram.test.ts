import { describe,expect,it,vi } from "vitest";
import { dispatchTelegram, readTelegramStatus, telegramConfiguration, type AlertLedger } from "./telegram.server";
import { centralQuietHours, disableNotification, ownerTestEvent, safeDeliveryError } from "./telegram-policy";
import { isOwnerAlertRequest } from "./telegram-api.server";
import type { Admin } from "@/lib/desk/server/admin";
import { kalshiCooldownAlert, savedPaperAlert, healthDeliveryCandidates } from "./worker-alerts.server";

const fakeEnv = {TELEGRAM_BOT_TOKEN:"123:synthetic_unit_test_only_not_real",TELEGRAM_CHAT_ID:"1234567",TELEGRAM_ALERTS_ENABLED:"on"};
const at=Date.UTC(2026,11,22,5,30);
function ledger(){
  const events=new Set<string>();
  const store:AlertLedger={
    reserve:vi.fn(async e=>{if(events.has(e.eventId))return "duplicate";events.add(e.eventId);return "reserved"}),
    finish:vi.fn(async()=>true),
  };return store;
}
const accept=()=>Response.json({ok:true,result:{message_id:1}});
describe("Telegram delivery",()=>{
  it("explicit test requests sound during quiet hours and only sends once under concurrent requests",async()=>{
    const saved=ledger(), fetcher=vi.fn(async()=>accept()), event=ownerTestEvent(at);
    expect(await Promise.all([dispatchTelegram(event,saved,{now:at,env:fakeEnv,fetcher}),dispatchTelegram(event,saved,{now:at,env:fakeEnv,fetcher})])).toEqual(["sent","duplicate"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const call=fetcher.mock.calls[0]! as unknown as [string,RequestInit];
    const body=JSON.parse(String(call[1].body));
    expect(body.disable_notification).toBe(false);expect(body.text).not.toContain(fakeEnv.TELEGRAM_BOT_TOKEN);
  });
  it("silences automatic events in quiet hours unless critical override applies",()=>{
    expect(centralQuietHours(at)).toBe(true);
    expect(disableNotification("signal",at,true,false)).toBe(true);
    expect(disableNotification("health",at,true,false)).toBe(true);
    expect(disableNotification("health",at,true,true)).toBe(false);
    expect(disableNotification("signal",at,true,true)).toBe(true);
    expect(disableNotification("signal",Date.UTC(2026,6,21,15),true,false)).toBe(false);
  });
  it("never repeats an uncertain send, never leaks raw provider errors",async()=>{
    const saved=ledger(),fetcher=vi.fn(async()=>{throw new Error(fakeEnv.TELEGRAM_BOT_TOKEN)});
    const event=ownerTestEvent(at);
    expect(await dispatchTelegram(event,saved,{now:at,env:fakeEnv,fetcher})).toBe("delivery_unknown");
    expect(await dispatchTelegram(event,saved,{now:at,env:fakeEnv,fetcher})).toBe("duplicate");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(saved.finish).mock.calls)).not.toContain(fakeEnv.TELEGRAM_BOT_TOKEN);
  });
  it("fails closed on no configuration, database claim failure, or disabled automatic alerts",async()=>{
    const saved=ledger(),fetcher=vi.fn(async()=>accept());
    expect(await dispatchTelegram(ownerTestEvent(at),saved,{env:{},fetcher})).toBe("not_configured");
    expect(telegramConfiguration({...fakeEnv,TELEGRAM_CHAT_ID:"-123"}).credentials).toBeNull();
    const event={eventId:"health:1",kind:"health" as const,text:"test"};
    expect(await dispatchTelegram(event,saved,{env:{...fakeEnv,TELEGRAM_ALERTS_ENABLED:"off"},fetcher})).toBe("disabled");
    vi.mocked(saved.reserve).mockResolvedValue("unavailable");
    expect(await dispatchTelegram(event,saved,{env:fakeEnv,fetcher})).toBe("ledger_unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("safe status never exposes credential values or unrecognized errors",async()=>{
    const status=await readTelegramStatus(undefined,fakeEnv);
    expect(status).toMatchObject({configured:true,ledgerReady:false,lastSentAt:null,lastError:null});
    expect(JSON.stringify(status)).not.toContain(fakeEnv.TELEGRAM_BOT_TOKEN);
    expect(JSON.stringify(status)).not.toContain(fakeEnv.TELEGRAM_CHAT_ID);
    expect(safeDeliveryError("secret provider text")).toBeNull();
  });
  it("owner route requires authenticated non-anonymous verified identity",async()=>{
    const id="d4c27159-7750-4bda-9b6b-6831526916f3";
    const getUser=vi.fn(async()=>({data:{user:{id,role:"authenticated",is_anonymous:false}},error:null}));
    const admin={auth:{getUser}} as unknown as Admin;
    const r=(token?:string)=>new Request("https://example.test/api/alerts/test",{method:"POST",headers:token?{authorization:`Bearer ${token}`}:{}});
    expect(await isOwnerAlertRequest(r(),admin,id)).toBe(false);expect(getUser).not.toHaveBeenCalled();
    expect(await isOwnerAlertRequest(r("a.b.c"),admin,id)).toBe(true);
    expect(await isOwnerAlertRequest(r("a.b.c"),admin,"00000000-0000-0000-0000-000000000000")).toBe(false);
    getUser.mockResolvedValue({data:{user:{id,role:"authenticated",is_anonymous:true}},error:null});
    expect(await isOwnerAlertRequest(r("a.b.c"),admin,id)).toBe(false);
  });
});
describe("worker events",()=>{
  it("Kalshi cooldown threshold uses verified remaining time and stable same-window keys",()=>{
    expect(kalshiCooldownAlert(at,60000)).toBeNull();
    expect(kalshiCooldownAlert(at,61001)?.eventId).toBe(kalshiCooldownAlert(at+1000,61000)?.eventId);
    expect(kalshiCooldownAlert(at,61001)?.text).toContain("62s remaining");
  });
  it("sends only for recorded, validated and still-in-window simulated entries",()=>{
    const close=Date.UTC(2026,11,22,5,45);
    const row={ticker:"KXBTC15M-TEST",asset:"BTC",kind:"paper",minute:11,scheduled_at:new Date(close-240000).toISOString(),captured_at:new Date(close-239000).toISOString(),window_end:new Date(close).toISOString(),missed:false,model_validated:true,signal:"ENTER YES",gate:null,rules_sha256:"verified-test",probability:.7,direction:"UP",edge:.09,side:"YES",entry_price:.57,fees:.02,inputs:{pUp:.7}};
    const now=close-238000;
    expect(savedPaperAlert(row,now)?.text).toContain("not a current executable quote");
    expect(savedPaperAlert({...row,model_validated:false},now)).toBeNull();
    expect(savedPaperAlert({...row,signal:"NO SIGNAL"},now)).toBeNull();
    expect(savedPaperAlert({...row,missed:true},now)).toBeNull();
    expect(savedPaperAlert(row,close-170000)).toBeNull();
    expect(savedPaperAlert(row,close-200000)).toBeNull();
  });
  it("keeps a complete five-asset alert within the payload cap, with exact review-only links",()=>{
    const close=Date.UTC(2026,11,28,14);
    const now=close-238000;
    const cohort=["BTC","ETH","SOL","XRP","DOGE"].map(asset=>savedPaperAlert({
      ticker:`KX${asset}15M-26DEC280900-00`,asset,kind:"paper",minute:11,scheduled_at:new Date(close-240000).toISOString(),
      captured_at:new Date(close-239000).toISOString(),window_end:new Date(close).toISOString(),missed:false,model_validated:true,
      signal:"ENTER NO",gate:null,rules_sha256:"verified-test",probability:.7,direction:"UP",edge:.09,side:"NO",entry_price:.57,fees:.02,inputs:{pUp:.7}
    },now)!);
    expect(cohort.every(e=>!!e&&e.text.includes("Estimated finish: UP")&&e.text.includes("Simulated side: NO")&&e.text.includes("Review or ignore"))).toBe(true);
    expect(cohort.map(e=>e.text).join("\n\n").length).toBeLessThanOrEqual(2000);
    expect(cohort.every(e=>!e.text.includes("orderSide="))).toBe(true);
  });
  it("old rolling miss streak does not retrigger and settlement receipts aggregate by close",()=>{
    const miss={id:"all-missed:12:123",kind:"checkpoint_misses" as const,mark:12,firstAt:at-900000,secondAt:at-1};
    expect(healthDeliveryCandidates([miss],at)).toHaveLength(1);
    expect(healthDeliveryCandidates([miss],at+600000)).toHaveLength(0);
    const late=(ticker:string)=>({id:"official-settlement-receipt:"+ticker,kind:"official_settlement_received_late" as const,ticker,closeAt:at-300000,receivedAt:at});
    const result=healthDeliveryCandidates([late("A"),late("B")],at);
    expect(result).toHaveLength(1);expect(result[0]?.text).toContain("2 official finalized");
  });
});
