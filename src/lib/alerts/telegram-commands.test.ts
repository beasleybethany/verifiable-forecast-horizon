import {expect,it,vi} from "vitest";
import {authenticWebhook,parseOwnerCommand} from "./telegram-commands-policy.server";
import {formatRecordedSignal,reconcileRecentMarks,telegramWebhookResponse} from "./telegram-commands.server";
import {disableNotification} from "./telegram-policy";
const secret="S".repeat(40), owner="1234567";
const update=(text="/status")=>({update_id:123,message:{chat:{id:Number(owner),type:"private"},from:{id:Number(owner),is_bot:false},text}});
it("fails closed for absent/disabled/incorrect webhook secret",()=>{
 expect(authenticWebhook(null,undefined,true)).toBe(false);
 expect(authenticWebhook(secret,secret,false)).toBe(false);
 expect(authenticWebhook("A".repeat(40),secret,true)).toBe(false);
 expect(authenticWebhook(secret,secret,true)).toBe(true);
});
it("only configured owner's private native message with stable update ID",()=>{
 expect(parseOwnerCommand(update("/signal ETH"),owner)).toEqual({updateId:123,command:"signal",asset:"ETH"});
 expect(parseOwnerCommand(update("/signal GOLD"),owner)?.command).toBe("help");
 expect(parseOwnerCommand(update("/quiet off"),owner)?.command).toBe("help");
 const u=update();u.message.chat.type="group";
 expect(parseOwnerCommand(u,owner)).toBeNull();
 expect(parseOwnerCommand(update(),"2345678")).toBeNull();
 expect(parseOwnerCommand(update(),undefined)).toBeNull();
 expect(parseOwnerCommand({...update(),update_id:null},owner)).toBeNull();
});
it("historical record labels cannot imply real-time or validated signal",()=>{
 const s=formatRecordedSignal({captured_at:"2026-12-22T00:00:00Z",model_validated:false,signal:"ENTER YES",gate:null,inputs:{pUp:.7},edge:.1,direction:"UP"},"BTC");
 expect(s).toContain("Model not validated");expect(s).toContain("Historical saved evidence");expect(s).not.toContain("Recorded paper signal:");
});
it("counts missing separately and rejects duplicate rows",()=>{
 const last=Date.UTC(2026,11,22,0,0);
 const r={window_end:new Date(last).toISOString(),asset:"BTC",kind:"prediction",minute:3,missed:true};
 expect(reconcileRecentMarks([r],last)?.[0]).toEqual({minute:3,recorded:1,missed:1,absent:19});
 expect(reconcileRecentMarks([r,r],last)).toBeNull();
});
it("owner commands are silent; explicit manual test can sound",()=>{
 expect(disableNotification("command",Date.UTC(2026,11,22,15),false,true)).toBe(true);
 expect(disableNotification("test",Date.UTC(2026,11,22,5),true,false)).toBe(false);
});
it("unconfigured webhook rejects without reading owner chat",async()=>{
 vi.stubEnv("TELEGRAM_COMMANDS_ENABLED","off");vi.stubEnv("TELEGRAM_WEBHOOK_SECRET","");
 try{const r=await telegramWebhookResponse(new Request("https://test.invalid/api/telegram/webhook",{method:"POST",body:JSON.stringify(update())}));expect(r.status).toBe(403);}finally{vi.unstubAllEnvs();}
});
