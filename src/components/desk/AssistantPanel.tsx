import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { askDeskAssistant } from "@/lib/assistant.functions";

type Msg = { role: "user" | "assistant"; content: string; error?: boolean };

export function AssistantPanel() {
  const ask = useServerFn(askDeskAssistant);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs, busy]);

  async function send() {
    const q = input.trim();
    if (!q || busy) return;
    const next = [...msgs, { role: "user" as const, content: q }];
    setMsgs(next); setInput(""); setBusy(true);
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session || session.user.is_anonymous) {
        setMsgs([...next, { role: "assistant", content: "Sign in with an authorized account in Owner Administration before using the assistant.", error: true }]);
        return;
      }
      const history = next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })).slice(-8);
      const r = await ask({ data: { messages: history.filter((m): m is { role: "user"; content: string } => m.role === "user") } });
      if (r.provider) setProvider(r.provider);
      setMsgs([...next, r.reply ? { role: "assistant", content: r.reply } : { role: "assistant", content: r.error ?? "No response.", error: true }]);
    } catch {
      setMsgs([...next, { role: "assistant", content: "Request failed. Check your sign-in and try again.", error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Research Assistant</h2>
        <span className="text-xs text-muted-foreground">Read-only · no orders{provider ? <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-primary">Assistant · {provider}</span> : null}</span>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">An authenticated account is required. <a href="/desk/owner-administration#owner-sign-in" className="underline">Open owner sign-in</a>.</p>
      <div ref={box} role="log" aria-label="Research conversation" aria-live="polite" className="h-80 space-y-2 overflow-y-auto rounded border border-border bg-background p-2">
        {msgs.length === 0 && <p className="text-xs text-muted-foreground">Ask about current signals, contracts or the track record, e.g. "Why is there no Bitcoin signal right now?"</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <span className={`inline-block max-w-[90%] whitespace-pre-wrap rounded px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-primary text-primary-foreground" : m.error ? "text-destructive" : "text-foreground"}`}>{m.content}</span>
          </div>
        ))}
        {busy && <div className="text-xs text-muted-foreground">Thinking…</div>}
      </div>
      <div className="mt-2 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          maxLength={2000} placeholder="Ask the desk…" aria-label="Ask the research assistant"
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1.5 text-sm text-foreground outline-hidden focus:border-ring" />
        <button onClick={send} disabled={busy || !input.trim()} className="min-h-11 shrink-0 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">Send</button>
      </div>
    </section>
  );
}
