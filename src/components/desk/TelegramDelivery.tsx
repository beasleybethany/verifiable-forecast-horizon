import {useState,useEffect} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {getOwnerResearchStatus} from "@/lib/owner-research.functions";
import {fmtCentralTimestamp} from "@/lib/desk/format";
import type {SafeStatus} from "@/lib/alerts/telegram.server";
const messages:Record<string,string>={sent:"Telegram accepted the test. Check your phone's actual sound or vibration.",duplicate:"A test was already attempted this minute. Wait one minute before retrying.",not_configured:"Telegram is not configured.",owner_required:"Verified owner sign-in required.",provider_rejected:"Telegram rejected delivery. Check the bot and chat configuration.",delivery_unknown:"Delivery is uncertain. Check your phone before testing again.",ledger_unavailable:"Delivery ledger unavailable; no additional send will be attempted."};
export function TelegramDelivery(){
  const status=useQuery({queryKey:["telegram-delivery-status"],queryFn:async()=>{
    const r=await fetch("/api/alerts/status",{cache:"no-store"}); if(!r.ok)throw Error("unavailable");return await r.json() as SafeStatus;
  },retry:false,refetchInterval:false});
  const [owner,setOwner]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  useEffect(()=>{
    let generation=0,alive=true;let unsubscribe:undefined|(()=>void);
    try{
      const {data}=supabase.auth.onAuthStateChange((_event,session)=>{
        const g=++generation;setOwner(false);setMessage("");
        if(session?.user)void getOwnerResearchStatus().then(()=>{if(alive&&g===generation)setOwner(true);}).catch(()=>{});
      });unsubscribe=()=>data.subscription.unsubscribe();
    }catch{/* never expose owner action without verified session */}
    return()=>{alive=false;unsubscribe?.();};
  },[]);
  async function send(){
    if(busy||!owner)return;
    setBusy(true);setMessage("");
    try{
      const {data}=await supabase.auth.getSession();
      const token=data.session?.access_token;
      if(!token){setMessage(messages["owner_required"]!);return;}
      const r=await fetch("/api/alerts/test",{method:"POST",headers:{authorization:`Bearer ${token}`},cache:"no-store"});
      const result=await r.json() as {status?:string};setMessage(messages[result.status??""]??"Test delivery unavailable.");
      void status.refetch();
    }catch{setMessage("Test delivery could not be confirmed. Check your phone first.");}
    finally{setBusy(false);}
  }
  const d=status.data;
  const label=status.isPending?"Checking Telegram…":status.isError?"Telegram delivery status unavailable":!d?.configured?"Not configured":!d.ledgerReady?"Configured credentials; delivery ledger unavailable":d.lastSentAt?"Telegram accepted previous delivery":"Configured; delivery not yet verified";
  return <div className="border-t pt-2 space-y-2">
    <p className="font-medium">Telegram status: {label}</p>
    {d?.lastSentAt&&<p>Last accepted: {fmtCentralTimestamp(Date.parse(d.lastSentAt))}{!d.configured && " (historical delivery, not confirmation of current configuration)"}</p>}
    {d?.lastError&&<p>{messages[d.lastError]??"Delivery status unavailable"}</p>}
    {d?.configured&&<p>Automatic alerts: {d.automatic?"enabled":"off"}. Server quiet hours: {d.quietHours?"10 PM–7 AM Central":"off"}; critical sound override {d.criticalOverride?"on":"off"}. An explicit test requests sound even during quiet hours.</p>}
    <p className="text-muted-foreground">{d && !d.configured ? "Telegram alerts are not configured on this deployment. Opening the bot does not enable deliveries." : "When configured and enabled, Telegram can deliver with Horizon closed. Sound depends on your phone and Telegram notification settings; delivery acceptance does not verify sound."}</p>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <a href="https://t.me/HorizonObservatoryAlertsBot" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded border border-border px-3">Open Telegram bot</a>
      <button type="button" className="min-h-11 rounded border border-border px-3 disabled:opacity-50" disabled={!owner||busy||!d?.configured||!d.ledgerReady} onClick={()=>void send()}>{busy?"Sending test…":"Send test Telegram alert"}</button>
    </div>
    {d && !d.configured && <p>Test unavailable until Telegram is configured.</p>}
    {!owner&&<a href="/desk/owner-administration#owner-sign-in" className="underline">Owner sign-in required to send a test.</a>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
