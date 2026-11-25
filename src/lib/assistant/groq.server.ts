// Read-only research assistant: builds a desk snapshot server-side and asks Groq. No trading/order endpoints are ever called.
import { loadMarkets } from "../desk/markets.server";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "llama-3.1-8b-instant";
export const MAX_TOKENS = 400;
export const MAX_MESSAGES = 8;

export type ChatMsg = { role: "user" | "assistant"; content: string };

async function snapshot(): Promise<string> {
  const now = Date.now();
  const errors: string[] = [];
  const loaded = await loadMarkets(now, errors);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { loadGuards } = await import("../desk/guards.server");
  const guards = await loadGuards(supabaseAdmin).catch(() => ({} as Record<string, unknown>));
  const { data: recs } = await supabaseAdmin.from("records")
    .select("ticker, asset, minute, signal, side, p_up_calibrated, official_result, missed, captured_at")
    .order("captured_at", { ascending: false }).limit(40);
  const contracts = loaded.views.map((m) => ({
    asset: m.asset, ticker: m.ticker, status: m.status, secondsLeft: Math.round((m.windowEnd - now) / 1000),
    reference: m.reference, yesAsk: m.yesAsk, noAsk: m.noAsk, yesDirection: m.yesDirection, rulesVerified: m.mappingVerified,
  }));
  return JSON.stringify({ now: new Date(now).toISOString(), contracts, guards, recentPredictions: recs ?? [], feedErrors: errors }).slice(0, 24000);
}

export async function askAssistant(messages: ChatMsg[]): Promise<{ reply: string | null; error: string | null }> {
  const key = process.env["GROQ_API_KEY"];
  if (!key) return { reply: null, error: "Assistant is not configured yet." };
  let ctx = "{}";
  try { ctx = await snapshot(); } catch (e) { console.error("assistant snapshot", e); }
  const system = `You are a concise, read-only research assistant for the Kalshi Edge Quant Desk. You can only explain the desk data below. You cannot place, change or cancel orders and must never suggest you did. Paper research only; never present anything as financial advice. Signals require a validated model, at least 5pt net edge and 3-5 minutes left; never assume YES means UP (use yesDirection). Answer briefly.\nDESK STATE (JSON):\n${ctx}`;
  try {
    const r = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, messages: [{ role: "system", content: system }, ...messages.slice(-MAX_MESSAGES)] }),
    });
    if (r.status === 429) return { reply: null, error: "Groq rate limit reached. Try again in a moment." };
    if (!r.ok) { console.error("groq", r.status, await r.text().catch(() => "")); return { reply: null, error: "The assistant couldn't answer right now." }; }
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const text = j.choices?.[0]?.message?.content?.trim();
    return text ? { reply: text, error: null } : { reply: null, error: "No response from the assistant." };
  } catch (e) {
    console.error("groq fetch", e);
    return { reply: null, error: "The assistant couldn't be reached." };
  }
}
