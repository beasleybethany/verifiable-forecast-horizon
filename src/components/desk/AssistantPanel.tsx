import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { askDeskAssistant } from "@/lib/assistant.functions";
import { getAsset, type AssetId } from "@/lib/desk/assets";

type Msg = { role: "user" | "assistant"; content: string; error?: boolean };

export function AssistantPanel({ asset = "BTC" }: { asset?: AssetId }) {
  const ask = useServerFn(askDeskAssistant);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sendNotice, setSendNotice] = useState("");
  const sending = useRef(false);
  const [access, setAccess] = useState<"checking" | "signed-out" | "signed-in" | "unavailable">("checking");
  const account = useRef<string | null>(null);
  const generation = useRef(0);
  const allowed = access === "signed-in";
  const commodity = getAsset(asset).kind === "commodity";
  const starters = commodity ? [
    `What market evidence is available for ${asset}?`,
    `Summarize recent recorded ${asset} market coverage`,
    `Why is ${asset} market data only?`,
  ] : [
    `Why is there no ${asset} signal right now?`,
    `Summarize recent ${asset} checkpoints and misses`,
    `What is blocking validation for ${asset}?`,
  ];
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo?.({ top: box.current.scrollHeight }); }, [msgs, busy]);

  // Session changes may occur while the route is open. Fail closed until a
  // non-anonymous session is observed; server authentication remains authoritative.
  useEffect(() => {
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!alive) return;
        const next = session && !session.user.is_anonymous ? session.user.id : null;
        if (next !== account.current) {
          generation.current++;
          if (account.current !== null) {
            // Do not carry private chat content across account changes.
            setMsgs([]); setInput(""); setProvider(null); setSendNotice("");
          }
          account.current = next;
        }
        setAccess(next ? "signed-in" : "signed-out");
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      setAccess("unavailable");
    }
    return () => { alive = false; generation.current++; unsubscribe?.(); };
  }, []);

  async function send() {
    const q = input.trim();
    const accountId = account.current;
    const sentGeneration = generation.current;
    if (!q || sending.current || !allowed || !accountId) return;
    sending.current = true;
    setSendNotice("");
    const next = [...msgs, { role: "user" as const, content: q }];
    setBusy(true);
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (generation.current !== sentGeneration) return;
      if (error || !session || session.user.is_anonymous || session.user.id !== accountId) {
        setAccess(error ? "unavailable" : "signed-out");
        if (!error) { setMsgs([]); setProvider(null); }
        setSendNotice("Sign in with an authorized account to send this question. Your draft is still here.");
        return;
      }
      const history = next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })).slice(-8);
      const r = await ask({ data: { messages: history.filter((m): m is { role: "user"; content: string } => m.role === "user") } });
      if (generation.current !== sentGeneration) return;
      if (!r.reply) {
        setSendNotice(r.error ?? "No response yet. Your draft is still here.");
        return;
      }
      if (r.provider) setProvider(r.provider);
      setInput("");
      setMsgs([...next, { role: "assistant", content: r.reply }]);
    } catch {
      if (generation.current !== sentGeneration) return;
      setSendNotice("Couldn’t send the question. Your draft is still here; check your connection and try again.");
    } finally { sending.current = false; setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Research Assistant</h2>
        <span className="text-xs text-muted-foreground">Read-only · no orders{provider ? <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-primary">Assistant · {provider}</span> : null}</span>
      </div>
      {!allowed && <div className="mb-3 flex flex-wrap items-center gap-2 rounded border border-border p-2 text-xs text-muted-foreground" role="status">
        <p className="min-w-0 flex-1">{access === "checking" ? "Checking sign-in…" : access === "unavailable" ? "Sign-in status unavailable. Questions are disabled until verified." : "Sign in with an authorized account to ask the desk."}</p>
        {access !== "checking" && <a href="/desk/owner-administration#owner-sign-in" className="inline-flex min-h-11 items-center rounded border border-border px-3 font-medium text-foreground">Sign in to ask the desk</a>}
      </div>}
      <div ref={box} role="log" aria-label="Research conversation" aria-live="polite" className="max-h-[min(40dvh,20rem)] space-y-2 overflow-y-auto rounded border border-border bg-background p-2">
        {msgs.length === 0 && <div className="space-y-2" role="group" aria-label="Starter questions">
          <p className="text-xs text-muted-foreground">{allowed ? "Choose a question or write your own. Starters fill the draft; nothing is sent automatically." : "Starter questions are available after sign-in."}</p>
          <div className="flex flex-wrap gap-2">
            {starters.map(question => <button key={question} type="button" disabled={!allowed || busy} onClick={() => setInput(question)} className="min-h-11 max-w-full rounded-full border border-border px-3 py-1.5 text-left text-xs text-foreground disabled:opacity-50">{question}</button>)}
          </div>
        </div>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <span className={`inline-block max-w-[90%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-primary text-primary-foreground" : m.error ? "text-destructive" : "text-foreground"}`}>{m.content}</span>
          </div>
        ))}
        {busy && <div className="text-xs text-muted-foreground">Thinking…</div>}
      </div>
      <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }} aria-busy={busy}>
        <label className="col-span-2 text-sm font-medium" htmlFor="research-question">Your question</label>
        <textarea id="research-question" value={input} onChange={(e) => setInput(e.target.value)}
          maxLength={2000} rows={2} placeholder="Ask the desk…" disabled={!allowed || busy} aria-disabled={!allowed || busy}
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-base text-foreground outline-hidden focus:border-ring disabled:opacity-50" />
        <button type="submit" disabled={!allowed || busy || !input.trim()} className="min-h-11 shrink-0 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
      </form>
      {sendNotice && <p className="mt-2 text-sm text-destructive" role="alert">{sendNotice}</p>}
    </section>
  );
}
