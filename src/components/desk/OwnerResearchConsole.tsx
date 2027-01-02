import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getOwnerResearchStatus } from "@/lib/owner-research.functions";
import { getTradingStatus } from "@/lib/trading.functions";
import { ownerSignInMessage } from "@/lib/desk/owner-signin-diagnostics";
import { lovable } from "@/integrations/lovable/index";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";

// Keep authentication on the production owner route, independent of preview URLs.
const ownerPage = "https://horizon-observatory.onrender.com/desk/owner-administration";

type AuthSnapshot = { userId: string | null; generation: number };
type OwnerStatus = Awaited<ReturnType<typeof getOwnerResearchStatus>>;
type TradingStatus = Awaited<ReturnType<typeof getTradingStatus>>;
const connectionLabel: Record<TradingStatus["demo"]["status"], string> = {
  not_configured: "Not configured",
  configured: "Configured (status only)",
  rejected_same_as_production: "Rejected — environment mismatch",
  invalid: "Invalid configuration",
};

export function OwnerResearchConsole() {
  const [auth, setAuth] = useState<AuthSnapshot | null>(null);
  const [verified, setVerified] = useState<{ generation: number; status: OwnerStatus } | null>(null);
  const [trading, setTrading] = useState<TradingStatus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    setPreview(window.location.hostname.endsWith(".vercel.app"));
  }, []);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!alive) return;
        setVerified(null);
        setTrading(null);
        setExpanded(false);
        setMessage("");
        setAuth((previous) => ({ userId: session?.user.id ?? null, generation: (previous?.generation ?? 0) + 1 }));
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      setMessage("Owner sign-in unavailable.");
    }
    return () => { alive = false; unsubscribe?.(); };
  }, []);

  useEffect(() => {
    if (!auth?.userId) return;
    let active = true;
    const generation = auth.generation;
    void getOwnerResearchStatus().then((status) => {
      if (active) setVerified({ generation, status });
    }).catch(() => {
      if (active) setMessage("Owner access not verified.");
    });
    return () => { active = false; };
  }, [auth]);

  const owner = auth?.userId && verified?.generation === auth.generation ? verified.status : null;

  useEffect(() => {
    if (!owner) return;
    let active = true;
    void getTradingStatus().then((status) => {
      if (active) setTrading(status);
    }).catch(() => {
      if (active) setMessage("Trading capability status unavailable.");
    });
    return () => { active = false; };
  }, [owner]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: ownerPage } });
      setMessage(error ? ownerSignInMessage(error) : "If this account is eligible, check your email for a sign-in link.");
    } catch (error) {
      setMessage(ownerSignInMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function signInWithLovable() {
    setBusy(true);
    try {
      const result = await lovable.auth.signInWithOAuth("lovable", { redirect_uri: ownerPage });
      if (result.error) setMessage("Sign in with Lovable unavailable.");
    } catch {
      setMessage("Sign in with Lovable unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setTrading(null);
    setVerified(null);
    setExpanded(false);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setMessage("Sign-out unavailable.");
    } catch {
      setMessage("Sign-out unavailable.");
    }
  }

  // The owner console is status-only. A server status response is informational,
  // never an instruction to enable interactive execution controls.
  const contradictory = trading && (trading.mode !== "research" || !trading.researchOnly ||
    trading.demo.orderPathEnabled || trading.live.orderPathEnabled || trading.live.armed);

  return <section className="desk-card space-y-2" aria-label="Owner access">
    {!auth?.userId ? <details open>
      <summary id="owner-sign-in" className="min-h-11 min-w-11 cursor-pointer py-2 text-sm">Owner sign-in</summary>
      {preview ? (
        <a href={ownerPage} referrerPolicy="no-referrer" className="inline-flex min-h-11 min-w-11 items-center underline">
          Continue on Horizon Observatory to sign in
        </a>
      ) : <>
      <form onSubmit={signIn} className="mt-2 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs">Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-11 min-w-11 rounded border border-border bg-background px-2 py-1 text-sm" /></label>
        <button type="submit" disabled={busy} className="min-h-11 min-w-11 rounded border border-border px-3 py-1 text-sm">{busy ? "Sending…" : "Send sign-in link"}</button>
      </form>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void signInWithLovable()} className="mt-2 min-h-11 min-w-11"><LovableMark />Sign in with Lovable</Button>
      </>}
    </details> : <div className="flex flex-wrap items-center gap-2">
      {owner && <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className="min-h-11 min-w-11 rounded border border-border px-3 py-1 text-sm">Trading · research only</button>}
      <button type="button" onClick={() => void signOut()} className="min-h-11 min-w-11 rounded border border-border px-3 py-1 text-sm">Sign out</button>
    </div>}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {owner && expanded && <div className="space-y-3 border-t border-border pt-3">
      <div><h2 className="text-sm font-semibold">Private trading research console</h2><p className="text-xs text-muted-foreground">Research and paper simulation only. Live and demo order submission are disabled.</p></div>
      <div className="grid gap-2 sm:grid-cols-3" aria-label="Operating mode status" role="group">
        <div className="rounded border border-border p-3 space-y-1" role="group" aria-label="Research and paper">
          <h3 className="text-sm font-semibold">Research and paper</h3>
          <p className="text-xs font-medium text-up">Active</p>
          <p className="text-xs text-muted-foreground">Read-only research and pretend-money practice. No exchange orders.</p>
        </div>
        <div className="rounded border border-border p-3 space-y-1" role="group" aria-label="Demo">
          <h3 className="text-sm font-semibold">Demo</h3>
          <p className="text-xs font-medium">Locked</p>
          <p className="text-xs text-muted-foreground">Connection status: <span>{trading ? connectionLabel[trading.demo.status] ?? "Not verified" : "Not verified"}</span></p>
          <p className="text-xs text-muted-foreground">Simulated exchange execution is disabled here.</p>
        </div>
        <div className="rounded border border-border p-3 space-y-1" role="group" aria-label="Live">
          <h3 className="text-sm font-semibold">Live</h3>
          <p className="text-xs font-medium">Locked</p>
          <p className="text-xs text-muted-foreground">Connection status: <span>{trading ? connectionLabel[trading.live.status] ?? "Not verified" : "Not verified"}</span></p>
          <p className="text-xs text-muted-foreground">Real-money execution is disabled here.</p>
        </div>
      </div>
      {contradictory && <p role="alert" className="text-xs text-wa">Reported capability status is inconsistent with this research-only build. This status-only panel stays locked.</p>}
      <p className="text-xs text-muted-foreground">These are status indicators, not mode switches or account controls. A configured connection does not establish that orders or protective exits are available.</p>
    </div>}
  </section>;
}
