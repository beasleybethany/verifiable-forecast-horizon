import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getOwnerResearchStatus } from "@/lib/owner-research.functions";
import { getTradingStatus, placeTradingOrder } from "@/lib/trading.functions";
import { ownerSignInMessage } from "@/lib/desk/owner-signin-diagnostics";
import { lovable } from "@/integrations/lovable/index";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";

type AuthSnapshot = { userId: string | null; generation: number };
type OwnerStatus = Awaited<ReturnType<typeof getOwnerResearchStatus>>;
type TradingStatus = Awaited<ReturnType<typeof getTradingStatus>>;
type TradeMode = "demo" | "live";

export function OwnerResearchConsole() {
  const [auth, setAuth] = useState<AuthSnapshot | null>(null);
  const [verified, setVerified] = useState<{ generation: number; status: OwnerStatus } | null>(null);
  const [trading, setTrading] = useState<TradingStatus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<TradeMode>("demo");
  const [ticker, setTicker] = useState("");
  const [side, setSide] = useState<"YES" | "NO">("YES");
  const [count, setCount] = useState("1");
  const [priceCents, setPriceCents] = useState("50");
  const [stopLossCents, setStopLossCents] = useState("");
  const [takeProfitCents, setTakeProfitCents] = useState("");
  const [confirmLive, setConfirmLive] = useState(false);
  const [livePhrase, setLivePhrase] = useState("");
  const [receipt, setReceipt] = useState("");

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
      const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + "/" } });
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
      const result = await lovable.auth.signInWithOAuth("lovable", { redirect_uri: window.location.origin });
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

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!owner || busy) return;
    if (mode === "live" && (!confirmLive || livePhrase !== "LIVE")) {
      setReceipt("Type LIVE and check the confirmation box before submitting a live order.");
      return;
    }
    setBusy(true);
    setReceipt("Submitting order…");
    const clientOrderId = crypto.randomUUID();
    try {
      const result = await placeTradingOrder({
        data: {
          mode,
          ticker,
          side,
          count: Number(count),
          priceCents: Number(priceCents),
          stopLossCents: stopLossCents.trim() === "" ? undefined : Number(stopLossCents),
          takeProfitCents: takeProfitCents.trim() === "" ? undefined : Number(takeProfitCents),
          clientOrderId,
          confirmLive: mode === "live" && confirmLive && livePhrase === "LIVE",
        },
      });
      const protection = result.protection
        ? ` · protection ${result.protection.status}${result.protection.message ? ` — ${result.protection.message}` : ""}`
        : "";
      setReceipt(`${result.mode.toUpperCase()} order ${result.orderId} · filled ${result.fillCount} · remaining ${result.remainingCount}${result.averageFillPrice ? ` · average ${result.averageFillPrice}` : ""}${protection}`);
    } catch (error) {
      setReceipt(error instanceof Error ? `${error.message} Client order ID ${clientOrderId}.` : `Order failed. Client order ID ${clientOrderId}.`);
    } finally {
      setBusy(false);
    }
  }

  return <section className="desk-card space-y-2" aria-label="Owner access">
    {!auth?.userId ? <details>
      <summary className="cursor-pointer text-sm">Owner sign-in</summary>
      <form onSubmit={signIn} className="mt-2 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs">Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
        <button type="submit" disabled={busy} className="rounded border border-border px-3 py-1 text-sm">{busy ? "Sending…" : "Send sign-in link"}</button>
      </form>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void signInWithLovable()} className="mt-2"><LovableMark />Sign in with Lovable</Button>
    </details> : <div className="flex flex-wrap items-center gap-2">
      {owner && <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className="rounded border border-border px-3 py-1 text-sm">Trading controls</button>}
      <button type="button" onClick={() => void signOut()} className="rounded border border-border px-3 py-1 text-sm">Sign out</button>
    </div>}
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {owner && expanded && <div className="space-y-3 border-t border-border pt-3">
      <div><h2 className="text-sm font-semibold">Private trading console</h2><p className="text-xs text-muted-foreground">Research and paper mode remain available. Orders require this owner session, server-side keys, a current quote preflight, and an immediate-or-cancel review.</p></div>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><dt>Demo</dt><dd>{trading?.demo.orderPathEnabled ? "Ready" : trading?.demo.status ?? "Checking…"}</dd><dt>Live</dt><dd>{trading?.live.orderPathEnabled ? "Armed" : trading?.live.armed ? trading.live.status : "Locked"}</dd></dl>
      {trading?.notes.map((note) => <p key={note} className="text-xs text-muted-foreground">{note}</p>)}
      <form onSubmit={submitOrder} className="space-y-3">
        <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
          <legend className="text-xs text-muted-foreground">Execution mode</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="owner-mode" checked={mode === "demo"} onChange={() => { setMode("demo"); setReceipt(""); }} />Demo · simulated funds</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="owner-mode" checked={mode === "live"} onChange={() => { setMode("live"); setReceipt(""); }} />Live · real money</label>
          <label className="grid gap-1 text-xs sm:col-span-2">Current crypto 15-minute ticker<input required value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="KXBTC15M-…" className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
          <label className="grid gap-1 text-xs">Side<select value={side} onChange={(e) => setSide(e.target.value as "YES" | "NO")} className="rounded border border-border bg-background px-2 py-1 text-sm"><option>YES</option><option>NO</option></select></label>
          <label className="grid gap-1 text-xs">Contracts (max 10)<input required type="number" min="1" max="10" step="1" value={count} onChange={(e) => setCount(e.target.value)} className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
          <label className="grid gap-1 text-xs sm:col-span-2">Maximum price per contract (10–90¢)<input required type="number" min="10" max="90" step="1" value={priceCents} onChange={(e) => setPriceCents(e.target.value)} className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
          <label className="grid gap-1 text-xs">Stop loss (¢)<input type="number" min="1" max="99" step="1" value={stopLossCents} onChange={(e) => setStopLossCents(e.target.value)} required={mode === "live"} placeholder="Below entry" className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
          <label className="grid gap-1 text-xs">Take profit (¢)<input type="number" min="1" max="99" step="1" value={takeProfitCents} onChange={(e) => setTakeProfitCents(e.target.value)} required={mode === "live"} placeholder="Above entry" className="rounded border border-border bg-background px-2 py-1 text-sm" /></label>
          <p className="text-xs text-muted-foreground sm:col-span-2">Protection is server-side: hard stop, two-poll stop-loss confirmation, 20% trailing stop, and take-profit all submit reducing-only IOC exits through the minute worker. Blank demo levels use a 30% stop / 50% target default; live orders must specify both.</p><p className="text-xs text-muted-foreground sm:col-span-2">Hard caps: 10 contracts, 25¢-dollar position cost ($25), 8¢-dollar normal-stop risk ($8), 5 open positions, and a $50 daily loss lockout. These are application safeguards, not exchange-native stops.</p>
        </fieldset>
        {mode === "live" && <fieldset disabled={busy} className="space-y-2 rounded border border-dn/40 p-2"><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmLive} onChange={(e) => setConfirmLive(e.target.checked)} />I understand this submits a real-money Kalshi order if the live key is armed.</label><label className="grid gap-1 text-xs">Type LIVE to unlock submission<input value={livePhrase} onChange={(e) => setLivePhrase(e.target.value.toUpperCase())} className="rounded border border-border bg-background px-2 py-1 text-sm" /></label></fieldset>}
        <button type="submit" disabled={busy || !trading || (mode === "demo" ? !trading.demo.orderPathEnabled : !trading.live.orderPathEnabled)} className="rounded border border-border px-3 py-2 text-sm">{busy ? "Submitting…" : mode === "live" ? "Submit live order" : "Submit demo order"}</button>
      </form>
      {receipt && <p role="status" className="break-words text-xs text-muted-foreground">{receipt}</p>}
    </div>}
  </section>;
}
