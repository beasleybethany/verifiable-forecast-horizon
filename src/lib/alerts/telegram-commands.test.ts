import {describe,it,expect,vi} from "vitest";
import {parseOwnerUpdate,COMMANDS} from "./telegram-commands";
import {handleTelegramWebhook,configureTelegramWebhook,matchesWebhookSecret} from "./telegram-commands-api.server";
const now=Date.UTC(2026,11,28,14);
const secret="a".repeat(64),env={TELEGRAM_WEBHOOK_SECRET:secret,TELEGRAM_BOT_TOKEN:"123:synthetic_test_not_a_real_token",TELEGRAM_CHAT_ID:"12345"};
const update=(text="/signal BTC",overrides:Record<string,unknown>={})=>({update_id:123,message:{date:now/1000,chat:{id:12345,type:"private"},from:{id:12345,is_bot:false},text,...overrides}});
const req=(body:unknown,token=secret)=>new Request("https://example.test/api/telegram/webhook",{method:"POST",headers:{"x-telegram-bot-api-secret-token":token,"content-type":"application/json"},body:JSON.stringify(body)});
const accepted=(result:unknown)=>new Response(JSON.stringify({ok:true,result}),{status:200});
function deps(){
  const ids=new Set<number>();
  return {reserve:vi.fn(async(id:number)=>{if(ids.has(id))return "duplicate" as const;ids.add(id);return "reserved" as const;}),reply:vi.fn(async()=> "Recorded research, not an order"),finish:vi.fn(async()=>{}),fetcher:vi.fn(async()=>accepted({message_id:1}))};
}
describe("private Telegram command grammar",()=>{
  it("supports allowlisted results, signal asset, aliases, health, and help",()=>{
    expect(parseOwnerUpdate(update(),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"signal",asset:"BTC"});
    expect(parseOwnerUpdate(update("/results sol"),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"results",asset:"SOL"});
    expect(parseOwnerUpdate(update("/health"),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"status"});
    expect(parseOwnerUpdate(update("/eth"),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"signal",asset:"ETH"});
    expect(parseOwnerUpdate(update("/trade BTC"),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"help"});
    expect(parseOwnerUpdate(update("/signal GOLD"),env.TELEGRAM_CHAT_ID,now)?.command).toEqual({name:"help"});
    expect(parseOwnerUpdate(update("/status@OtherBot"),env.TELEGRAM_CHAT_ID,now)).toBeNull();
  });
  it("ignores wrong owners, group messages, bots, stale or future updates and free-form text",()=>{
    for(const msg of [update("/test",{chat:{id:12345,type:"group"}}),update("/test",{from:{id:99,is_bot:false}}),update("/test",{from:{id:12345,is_bot:true}}),update("/test",{date:now/1000-301}),update("/test",{date:now/1000+31}),update("make me money")])
      expect(parseOwnerUpdate(msg,env.TELEGRAM_CHAT_ID,now)).toBeNull();
  });
});
describe("owner-only authenticated commands",()=>{
  it("fails closed without correct secret and does not access database or send",async()=>{
    const d=deps();
    expect(matchesWebhookSecret(secret,undefined)).toBe(false);
    expect((await handleTelegramWebhook(req(update(),"b".repeat(64)),d,env,now)).status).toBe(403);
    expect(d.reserve).not.toHaveBeenCalled();expect(d.fetcher).not.toHaveBeenCalled();
    expect((await handleTelegramWebhook(req(update("/test",{chat:{id:999,type:"private"}})),d,env,now)).status).toBe(200);
    expect(d.reserve).not.toHaveBeenCalled();
  });
  it("deduplicates even concurrent identical requests and only owner /test requests sound",async()=>{
    const d=deps();
    const result=await Promise.all([handleTelegramWebhook(req(update("/test")),d,env,now),handleTelegramWebhook(req(update("/test")),d,env,now)]);
    expect(d.fetcher).toHaveBeenCalledTimes(1);
    expect(await Promise.all(result.map(x=>x.json()))).toEqual([{status:"sent"},{status:"duplicate"}]);
    const call=d.fetcher.mock.calls[0] as unknown as [string,RequestInit];
    expect(JSON.parse(String(call[1].body))).toMatchObject({chat_id:"12345",disable_notification:false});
    const another=deps();await handleTelegramWebhook(req(update("/status")),another,env,now);
    const call2=another.fetcher.mock.calls[0] as unknown as [string,RequestInit];
    expect(JSON.parse(String(call2[1].body))).toMatchObject({disable_notification:true});
  });
  it("does not send if the ledger is unavailable or rate-limited",async()=>{
    const d=deps();
    const reject=vi.fn(async()=>"rate_limited" as const);
    expect((await handleTelegramWebhook(req(update()),{...d,reserve:reject},env,now)).status).toBe(200);
    expect(d.fetcher).not.toHaveBeenCalled();
    expect((await handleTelegramWebhook(req(update()),{...d,reserve:async()=>"unavailable"},env,now)).status).toBe(503);
    expect(d.fetcher).not.toHaveBeenCalled();
  });
  it("sends one honest fallback when a slow data lookup fails to return",async()=>{
    vi.useFakeTimers();
    try{
      const d=deps();
      const pending=handleTelegramWebhook(req(update("/results")),{...d,reply:()=>new Promise<string>(()=>{})},env,now);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await (await pending).json()).toEqual({status:"sent"});
      expect(d.fetcher).toHaveBeenCalledTimes(1);
      const call=d.fetcher.mock.calls[0] as unknown as [string,RequestInit];
      expect(JSON.parse(String(call[1].body)).text).toContain("lookup timed out");
    }finally{vi.useRealTimers();}
  });
  it("never repeats an uncertain provider send or reveals raw secrets",async()=>{
    const d=deps();d.fetcher.mockRejectedValueOnce(new Error(env.TELEGRAM_BOT_TOKEN));
    const r=await handleTelegramWebhook(req(update()),d,env,now);
    expect(await r.json()).toEqual({status:"unknown"});
    expect(await (await handleTelegramWebhook(req(update()),d,env,now)).json()).toEqual({status:"duplicate"});
    expect(d.fetcher).toHaveBeenCalledTimes(1);
  });
});
describe("fixed Telegram webhook configuration",()=>{
  const setup=(s=secret)=>new Request("https://example.test/api/telegram/configure",{method:"POST",headers:{"x-horizon-telegram-setup-secret":s}});
  const make=()=>{
    const route="https://horizon-observatory.onrender.com/api/telegram/webhook";
    return vi.fn(async(url:string,init?:RequestInit)=>{
      const method=url.split("/").at(-1);
      if(method==="getMe")return accepted({username:"HorizonObservatoryAlertsBot"});
      if(method==="getWebhookInfo")return accepted({url:route});
      if(method==="getMyCommands")return accepted(COMMANDS);
      if(method==="setWebhook"){expect(JSON.parse(String(init?.body))).toEqual({url:route,secret_token:secret,allowed_updates:["message"],max_connections:2,drop_pending_updates:false});return accepted(true);}
      if(method==="setMyCommands"){expect(JSON.parse(String(init?.body)).scope).toEqual({type:"chat",chat_id:"12345"});return accepted(true);}
      return new Response("",{status:404});
    });
  };
  it("requires a setup secret, confirms exact bot identity, fixes webhook and private menu",async()=>{
    const f=make();
    expect((await configureTelegramWebhook(setup("b".repeat(64)),env,f as typeof fetch)).status).toBe(403);
    expect(f).not.toHaveBeenCalled();
    expect(await (await configureTelegramWebhook(setup(),env,f as typeof fetch)).json()).toEqual({status:"webhook_and_private_menu_verified"});
    expect(f).toHaveBeenCalledTimes(6);
  });
  it("will not modify a different bot or unrecognized webhook",async()=>{
    const f=vi.fn(async()=>accepted({username:"SomeOtherBot"}));
    expect((await configureTelegramWebhook(setup(),env,f as typeof fetch)).status).toBe(409);expect(f).toHaveBeenCalledTimes(1);
    const g=vi.fn().mockResolvedValueOnce(accepted({username:"HorizonObservatoryAlertsBot"})).mockResolvedValueOnce(accepted({url:"https://example.com/other"}));
    expect((await configureTelegramWebhook(setup(),env,g as typeof fetch)).status).toBe(409);expect(g).toHaveBeenCalledTimes(2);
  });
});
