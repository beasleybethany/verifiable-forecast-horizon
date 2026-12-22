import { isConfiguredOwner } from "@/lib/desk/owner-research";
import { getAdmin, type Admin } from "@/lib/desk/server/admin";
import { databaseAlertLedger, dispatchTelegram, readTelegramStatus, telegramConfiguration } from "./telegram.server";
import { ownerTestEvent } from "./telegram-policy";
const headers={"Cache-Control":"no-store"};
export async function isOwnerAlertRequest(request:Request,admin:Admin,owner:string|undefined) {
  const authorization=request.headers.get("authorization");
  if(!authorization?.startsWith("Bearer "))return false;
  const token=authorization.slice(7);
  if(!token||token.split(".").length!==3)return false;
  try {
    const {data,error}=await admin.auth.getUser(token);
    return !error && !!data.user && data.user.is_anonymous!==true && data.user.role==="authenticated" && isConfiguredOwner(data.user.id,owner);
  } catch { return false; }
}
export async function alertStatusResponse() {
  try { return Response.json(await readTelegramStatus(await getAdmin()),{headers}); }
  catch { return Response.json(await readTelegramStatus(),{headers,status:503}); }
}
export async function testAlertResponse(request: Request) {
  if(request.method!=="POST")return Response.json({status:"method_not_allowed"},{headers,status:405});
  try {
    const admin=await getAdmin();
    if(!await isOwnerAlertRequest(request,admin,process.env["FORECAST_OWNER_USER_ID"]))return Response.json({status:"owner_required"},{headers,status:403});
    if(!telegramConfiguration().credentials)return Response.json({status:"not_configured"},{headers,status:503});
    const result=await dispatchTelegram(ownerTestEvent(Date.now()),databaseAlertLedger(admin));
    const status=result==="sent"?200:result==="duplicate"?429:503;
    return Response.json({status:result},{headers,status});
  }catch{return Response.json({status:"ledger_unavailable"},{headers,status:503});}
}
