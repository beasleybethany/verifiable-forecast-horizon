import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getOwnerResearchStatus, getOwnerDemoConnection } from "@/lib/owner-research.functions";
import { ownerSignInMessage } from "@/lib/desk/owner-signin-diagnostics";
import { lovable } from "@/integrations/lovable/index";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";

type AuthSnapshot={userId:string|null; generation:number};
type OwnerStatus=Awaited<ReturnType<typeof getOwnerResearchStatus>>;

function DemoConnectionPanel() {
  const [result,setResult]=useState<Awaited<ReturnType<typeof getOwnerDemoConnection>>["status"]|null>(null);
  const [busy,setBusy]=useState(false);
  async function check(){
    if(busy)return;
    setBusy(true);
    setResult(null);
    try { setResult((await getOwnerDemoConnection()).status); }
    catch { setResult("unavailable"); }
    finally { setBusy(false); }
  }
  const labels={available:"Demo credentials verified for read-only access.",not_configured:"Demo secrets not configured.",rate_limited:"Demo check rate limited. Retry later.",unavailable:"Demo connection unavailable or rejected."};
  return <div className="space-y-2 border-t border-border pt-3">
    <h3 className="text-sm font-semibold">Kalshi demo connection</h3>
    <p className="text-xs text-muted-foreground">Set KALSHI_DEMO_API_KEY_ID and KALSHI_DEMO_PRIVATE_KEY in server-side secrets. No live credentials are used by this check.</p>
    <button type="button" onClick={()=>void check()} disabled={busy} className="rounded border border-border px-3 py-1 text-sm">{busy?"Checking…":"Check demo connection"}</button>
    {result&&<p role="status" className="text-xs">{labels[result]}</p>}
    <p className="text-xs text-muted-foreground">Execution remains Off. A successful connection does not enable orders or unlock Live.</p>
  </div>;
}

export function OwnerResearchConsole() {
  const [auth,setAuth]=useState<AuthSnapshot|null>(null);
  const [verified,setVerified]=useState<{generation:number;status:OwnerStatus}|null>(null);
  const [expanded,setExpanded]=useState(false);
  const [email,setEmail]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let alive=true;
    let unsubscribe: (()=>void)|undefined;
    try {
      const {data}=supabase.auth.onAuthStateChange((_event,session)=>{
        if(!alive)return;
        setVerified(null);
        setExpanded(false);
        setMessage("");
        setAuth(previous=>({userId:session?.user.id??null,generation:(previous?.generation??0)+1}));
      });
      unsubscribe=()=>data.subscription.unsubscribe();
    } catch {
      setMessage("Owner sign-in unavailable.");
    }
    return ()=>{alive=false;unsubscribe?.();};
  },[]);
  useEffect(()=>{
    if(!auth?.userId)return;
    let active=true;
    const generation=auth.generation;
    void getOwnerResearchStatus().then(status=>{
      if(active)setVerified({generation,status});
    }).catch(()=>{
      if(active)setMessage("Owner access not verified.");
    });
    return ()=>{active=false;};
  },[auth]);
  async function signIn(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setBusy(true);
    try{
      const {error}=await supabase.auth.signInWithOtp({email:email.trim(),options:{shouldCreateUser:false,emailRedirectTo:window.location.origin+"/"}});
      setMessage(error?ownerSignInMessage(error):"If this account is eligible, check your email for a sign-in link.");
    }catch(error){setMessage(ownerSignInMessage(error));}
    finally{setBusy(false);}
  }
  async function signInWithLovable(){
    setBusy(true);
    try{
      const result=await lovable.auth.signInWithOAuth("lovable",{redirect_uri:window.location.origin});
      if(result.error)setMessage("Sign in with Lovable unavailable.");
    }catch{setMessage("Sign in with Lovable unavailable.");}
    finally{setBusy(false);}
  }
  async function signOut(){
    setVerified(null);setExpanded(false);
    try{const {error}=await supabase.auth.signOut();if(error)setMessage("Sign-out unavailable.");}
    catch{setMessage("Sign-out unavailable.");}
  }
  const owner=auth?.userId && verified?.generation===auth.generation ? verified.status : null;
  return <section className="desk-card space-y-2" aria-label="Owner access">
    {!auth?.userId ? <details>
      <summary className="cursor-pointer text-sm">Owner sign-in</summary>
      <form onSubmit={signIn} className="mt-2 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs">Email<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className="rounded border border-border bg-background px-2 py-1 text-sm"/></label>
        <button type="submit" disabled={busy} className="rounded border border-border px-3 py-1 text-sm">{busy?"Sending…":"Send sign-in link"}</button>
      </form>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void signInWithLovable()} className="mt-2">
        <LovableMark />
        Sign in with Lovable
      </Button>
    </details> : <div className="flex flex-wrap items-center gap-2">
      {owner&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} className="rounded border border-border px-3 py-1 text-sm">Trading · research only</button>}
      <button type="button" onClick={()=>void signOut()} className="rounded border border-border px-3 py-1 text-sm">Sign out</button>
    </div>}
    {message&&<p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {owner&&expanded&&<div className="space-y-3 border-t border-border pt-3">
      <h2 className="text-sm font-semibold">Private trading research console</h2>
      <p className="text-xs text-muted-foreground">No broker execution is connected. No balances are stored or simulated here.</p>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="text-xs text-muted-foreground">Execution mode</legend>
        <label><input type="radio" name="owner-mode" checked readOnly/> Off (active)</label>
        <label><input type="radio" name="owner-mode" disabled/> Demo (not connected)</label>
        <label><input type="radio" name="owner-mode" disabled/> Live (locked)</label>
      </fieldset>
      <DemoConnectionPanel key={auth?.generation}/>
      <dl className="grid grid-cols-2 gap-2 text-sm"><dt>Kalshi balance</dt><dd>Unavailable</dd><dt>Positions and fills</dt><dd>Unavailable</dd><dt>Paper qualification</dt><dd>Not established</dd></dl>
      <p className="text-xs text-muted-foreground">Account data, reconciliation and verified paper evidence are not connected to this console. The disabled controls cannot submit or cancel an order.</p>
    </div>}
  </section>;
}
