import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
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
      const history = next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })).slice(-8);
      const r = await ask({ data: { messages: history.filter((m): m is { role: "user"; content: string } => m.role === "user") } });
      if (r.provider) setProvider(r.provider);
      setMsgs([...next, r.reply ? { role: "assistant", content: r.reply } : { role: "assistant", content: r.error ?? "No response.", error: true }]);
    } catch {
      setMsgs([...next, { role: "assistant", content: "Request failed. Try again.", error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-lg border border-[#26303c] bg-[#171e27] p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#e6ebf1]">Research Assistant</h2>
        <span className="text-xs text-[#8a97a8]">Read-only · no orders{provider ? <span className="ml-2 rounded border border-[#26303c] px-1.5 py-0.5 text-[#f2c14e]">Assistant · {provider}</span> : null}</span>
      </div>
      <div ref={box} className="h-64 space-y-2 overflow-y-auto rounded border border-[#26303c] bg-[#0e1319] p-2">
        {msgs.length === 0 && <p className="text-xs text-[#8a97a8]">Ask about current signals, contracts or the track record, e.g. "Why is BTC NO BET right now?"</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <span className={`inline-block max-w-[90%] whitespace-pre-wrap rounded px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-[#f2c14e] text-[#0e1319]" : m.error ? "text-[#ff6b6b]" : "text-[#e6ebf1]"}`}>{m.content}</span>
          </div>
        ))}
        {busy && <div className="text-xs text-[#8a97a8]">Thinking…</div>}
      </div>
      <div className="mt-2 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Ask the desk…" aria-label="Ask the research assistant"
          className="min-w-0 flex-1 rounded border border-[#26303c] bg-[#0e1319] px-2 py-1.5 text-sm text-[#e6ebf1] outline-hidden focus:border-[#f2c14e]" />
        <button onClick={send} disabled={busy || !input.trim()} className="shrink-0 rounded bg-[#f2c14e] px-3 py-1.5 text-sm font-medium text-[#0e1319] disabled:opacity-50">Send</button>
      </div>
    </section>
  );
}
