// Read-only research assistant. Sends only public desk data (contracts, model status, recent public predictions)
// to the first configured AI provider. Never reads internal audit/worker data; never calls order endpoints.
import { loadMarkets } from "../desk/markets.server";

export const MAX_TOKENS = 400;
export const MAX_MESSAGES = 8;
const TIMEOUT_MS = 12_000;
const SNAPSHOT_CHARS = 16_000;

export type ChatMsg = { role: "user" | "assistant"; content: string };
export type AssistantResult = { reply: string | null; error: string | null; provider: string | null };

type Provider = { name: string; type: "openai" | "anthropic"; url: string; model: string; apiKey: string; headers?: Record<string, string> | undefined };

export function pickProvider(env: Record<string, string | undefined> = process.env): Provider | null {
  const oa = (name: string, url: string, key: string | undefined, model: string, headers?: Record<string, string>): Provider | null =>
    key ? { name, type: "openai", url, model, apiKey: key, headers } : null;
  return (
    oa("OpenAI", "https://api.openai.com/v1/chat/completions", env["OPENAI_API_KEY"], env["OPENAI_MODEL"] ?? "gpt-4o-mini") ??
    (env["ANTHROPIC_API_KEY"] ? { name: "Anthropic", type: "anthropic", url: "https://api.anthropic.com/v1/messages", model: env["ANTHROPIC_MODEL"] ?? "claude-3-5-haiku-latest", apiKey: env["ANTHROPIC_API_KEY"] } : null) ??
    oa("DeepSeek", "https://api.deepseek.com/chat/completions", env["DEEPSEEK_API_KEY"], env["DEEPSEEK_MODEL"] ?? "deepseek-chat") ??
    oa("Gemini", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", env["GEMINI_API_KEY"], env["GEMINI_MODEL"] ?? "gemini-2.5-flash") ??
    oa("Groq", "https://api.groq.com/openai/v1/chat/completions", env["GROQ_API_KEY"], env["GROQ_MODEL"] ?? "llama-3.3-70b-versatile") ??
    oa("OpenRouter", "https://openrouter.ai/api/v1/chat/completions", env["OPENROUTER_API_KEY"], env["OPENROUTER_MODEL"] ?? "meta-llama/llama-3.3-70b-instruct",
      { "HTTP-Referer": "https://verifiable-forecast-horizon.lovable.app", "X-Title": "Kalshi Edge Quant Desk" })
  );
}

const TRADE_INTENT = /\b(place|submit|execute|send|cancel|buy|sell)\b.{0,30}\b(order|trade|contracts?|position)\b|\bhow (much|many).{0,20}\b(bet|stake|wager|size)\b/i;
export const REFUSAL = "I'm a read-only research assistant. I can't place, size or recommend real trades — I can only explain what the desk's gates and evidence show.";

async function snapshot(): Promise<string> {
  const now = Date.now();
  const errors: string[] = [];
  const loaded = await loadMarkets(now, errors);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Public research tables only — no worker_runs, error logs or other internal audit data.
  const [{ data: recs }, { data: models }] = await Promise.all([
    supabaseAdmin.from("records").select("asset, minute, signal, side, p_up_calibrated, official_result, missed, captured_at").order("captured_at", { ascending: false }).limit(20),
    supabaseAdmin.from("models").select("asset, version, status, validated").eq("status", "current_production").limit(20),
  ]);
  const contracts = loaded.views.map((m) => ({
    asset: m.asset, ticker: m.ticker, status: m.status, secondsLeft: Math.round((m.windowEnd - now) / 1000),
    reference: m.reference, yesAsk: m.yesAsk, noAsk: m.noAsk, yesDirection: m.yesDirection, rulesVerified: m.mappingVerified,
  }));
  return JSON.stringify({ now: new Date(now).toISOString(), contracts, productionModels: models ?? [], recentPredictions: recs ?? [] }).slice(0, SNAPSHOT_CHARS);
}

const SYSTEM = `You are a concise, read-only research assistant for the Kalshi Edge Quant Desk. You only explain the desk data provided. You cannot place, change or cancel orders, never suggest you did, and never give sizing or financial advice; paper research only. Research Rules (v2): a signal needs verified rules mapping, a published strike, data quality HIGH or MEDIUM-HIGH (any critical feed older than 4s forces NO SIGNAL), 3:00–5:30 left in the window, a walk-forward validated model, both quotes, and net edge of at least 6.5 points after the taker fee and a 1¢ buffer. Never assume YES means UP (use yesDirection). Answer briefly.`;

export async function askAssistant(messages: ChatMsg[]): Promise<AssistantResult> {
  const last = messages[messages.length - 1];
  if (last?.role === "user" && TRADE_INTENT.test(last.content)) return { reply: REFUSAL, error: null, provider: null };
  const p = pickProvider();
  if (!p) return { reply: null, error: "Assistant is not configured yet.", provider: null };
  let ctx = "{}";
  try { ctx = await snapshot(); } catch (e) { console.error("assistant snapshot", e); }
  const system = `${SYSTEM}\nDESK STATE (JSON):\n${ctx}`;
  const msgs = messages.slice(-MAX_MESSAGES);
  try {
    const anth = p.type === "anthropic";
    const r = await fetch(p.url, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: anth
        ? { "Content-Type": "application/json", "x-api-key": p.apiKey, "anthropic-version": "2023-06-01" }
        : { "Content-Type": "application/json", Authorization: `Bearer ${p.apiKey}`, ...p.headers },
      body: JSON.stringify(anth
        ? { model: p.model, max_tokens: MAX_TOKENS, system, messages: msgs }
        : { model: p.model, max_tokens: MAX_TOKENS, messages: [{ role: "system", content: system }, ...msgs] }),
    });
    if (r.status === 429) return { reply: null, error: `${p.name} rate limit reached. Try again in a moment.`, provider: p.name };
    if (!r.ok) { console.error("assistant", p.name, r.status, await r.text().catch(() => "")); return { reply: null, error: "The assistant couldn't answer right now.", provider: p.name }; }
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[]; content?: { type: string; text?: string }[] };
    const text = (anth ? j.content?.find((c) => c.type === "text")?.text : j.choices?.[0]?.message?.content)?.trim();
    return text ? { reply: text, error: null, provider: p.name } : { reply: null, error: "No response from the assistant.", provider: p.name };
  } catch (e) {
    console.error("assistant fetch", p.name, e);
    return { reply: null, error: "The assistant couldn't be reached.", provider: p.name };
  }
}
