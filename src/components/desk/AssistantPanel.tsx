import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { askDeskAssistant } from "@/lib/assistant.functions";

type Msg = { role: "user" | "assistant"; content: string; error?: boolean };

export function AssistantPanel() {
  const ask = useServerFn(askDeskAssistant);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sendNotice, setSendNotice] = useState("");
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs, busy]);

  async function send() {
    const q = input.trim();
    if (!q || sending.current) return;
    sending.current = true;
    setSendNotice("");
    const next = [...msgs, { role: "user" as const, content: q }];
    setBusy(true);
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session || session.user.is_anonymous) {
        setSendNotice("Sign in with an authorized account to send this question. Your draft is still here.");
        return;
      }
      const history = next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })).slice(-8);
      const r = await ask({ data: { messages: history.filter((m): m is { role: "user"; content: string } => m.role === "user") } });
      if (!r.reply) {
        setSendNotice(r.error ?? "No response yet. Your draft is still here.");
        return;
      }
      if (r.provider) setProvider(r.provider);
      setInput("");
      setMsgs([...next, { role: "assistant", content: r.reply }]);
    } catch {
      setSendNotice("Couldn’t send the question. Your draft is still here; check your connection and try again.");
    } finally { sending.current = false; setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Research Assistant</h2>
        <span className="text-xs text-muted-foreground">Read-only · no orders{provider ? <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-primary">Assistant · {provider}</span> : null}</span>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">An authenticated account is required. <a href="/desk/owner-administration#owner-sign-in" className="underline">Open owner sign-in</a>.</p>
      <div ref={box} role="log" aria-label="Research conversation" aria-live="polite" className="max-h-[min(40dvh,20rem)] min-h-28 space-y-2 overflow-y-auto rounded border border-border bg-background p-2">
        {msgs.length === 0 && <p className="text-xs text-muted-foreground">Ask about current signals, contracts or the track record, e.g. "Why is there no Bitcoin signal right now?"</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <span className={`inline-block max-w-[90%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-primary text-primary-foreground" : m.error ? "text-destructive" : "text-foreground"}`}>{m.content}</span>
          </div>
        ))}
        {busy && <div className="text-xs text-muted-foreground">Thinking…</div>}
      </div>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }} aria-busy={busy}>
        <label className="w-full text-sm font-medium" htmlFor="research-question">Your question</label>
        <textarea id="research-question" value={input} onChange={(e) => setInput(e.target.value)}
          maxLength={2000} rows={2} placeholder="Ask the desk…" readOnly={busy}
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-base text-foreground outline-hidden focus:border-ring" />
        <button type="submit" disabled={busy || !input.trim()} className="min-h-11 shrink-0 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
      </form>
      {sendNotice && <p className="mt-2 text-sm text-destructive" role="alert">{sendNotice}</p>}
    </section>
  );
}
