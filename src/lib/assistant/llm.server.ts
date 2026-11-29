// Read-only research assistant. Sends only public desk data (contracts, model status, recent public predictions)
// to Lovable AI. Never reads internal audit/worker data; never calls order endpoints.
import { GatewayError, generateResponse } from "@lovable.dev/ai-gateway";
import { loadMarkets } from "../desk/markets.server";

export const MAX_TOKENS = 400;
export const MAX_MESSAGES = 8;
const TIMEOUT_MS = 12_000;
const SNAPSHOT_CHARS = 16_000;
const PROVIDER = "Lovable AI";
const MODEL = "openai/gpt-6-astra";

export type ChatMsg = { role: "user" | "assistant"; content: string };
export type AssistantResult = { reply: string | null; error: string | null; provider: string | null };

const TRADE_INTENT = /\b(place|submit|execute|send|cancel|buy|sell)\b.{0,30}\b(order|trade|contracts?|position)\b|\bhow (much|many).{0,20}\b(bet|stake|wager|size)\b/i;
export const REFUSAL = "I'm a read-only research assistant. I can't place, size or recommend real trades — I can only explain what the desk's gates and evidence show.";

async function snapshot(): Promise<string> {
  const now = Date.now();
  const errors: string[] = [];
  const loaded = await loadMarkets(now, errors);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Public research tables only — no worker_runs, error logs or other internal audit data.
  const [recordsRead, modelsRead] = await Promise.all([
    supabaseAdmin.from("records").select("asset, minute, signal, side, p_up_calibrated, official_result, missed, captured_at").order("captured_at", { ascending: false }).limit(20),
    supabaseAdmin.from("models").select("asset, version, status, validated").eq("status", "current_production").limit(20),
  ]);
  if (recordsRead.error || modelsRead.error || !recordsRead.data || !modelsRead.data) {
    throw new Error("Research evidence unavailable");
  }
  const observedAt = Date.now();
  const contracts = loaded.views.map((m) => ({
    asset: m.asset, ticker: m.ticker, status: m.status, secondsLeft: Math.round((m.windowEnd - observedAt) / 1000),
    reference: m.reference, yesAsk: m.yesAsk, noAsk: m.noAsk, yesDirection: m.yesDirection, rulesVerified: m.mappingVerified,
    fetchedAt: m.fetchedAt, quoteFresh: Number.isFinite(m.fetchedAt) && observedAt >= m.fetchedAt && observedAt - m.fetchedAt <= 4000,
  }));
  const marketCoverage = contracts.length === 0 ? "unavailable" : errors.length > 0 || contracts.length < 8 ? "partial" : "complete";
  const context = JSON.stringify({ now: new Date(observedAt).toISOString(), marketCoverage, contracts, productionModels: modelsRead.data, recentPredictions: recordsRead.data });
  if (context.length > SNAPSHOT_CHARS) throw new Error("Research evidence exceeds context limit");
  return context;
}

const SYSTEM = `You are a concise, read-only research assistant for the Kalshi Edge Quant Desk. You only explain the desk data provided. You cannot place, change or cancel orders, never suggest you did, and never give sizing or financial advice; paper research only. Research Rules (v2): a signal needs verified rules mapping, a published strike, data quality HIGH or MEDIUM-HIGH (any critical feed older than 4s forces NO SIGNAL), 3:00–5:30 left in the window, a walk-forward validated model, both quotes, and net edge of at least 6.5 points after the taker fee and a 1¢ buffer. Never assume YES means UP (use yesDirection). Do not infer missing contracts or use quotes with quoteFresh=false as live evidence. Empty productionModels means no current production models were returned by a successful read. Recent predictions are not a complete track record; never calculate an overall win rate from them. The snapshot does not establish spot-feed freshness or current signal eligibility. Answer briefly.`;

function failure(error: GatewayError): AssistantResult {
  console.error("assistant gateway", error.name, error.code);
  if (error.code === "rate_limited") {
    return { reply: null, error: "Lovable AI rate limit reached. Try again in a moment.", provider: PROVIDER };
  }
  if (error.code === "payment_required") {
    return { reply: null, error: "Lovable AI needs workspace credits before the assistant can answer.", provider: PROVIDER };
  }
  if (error.code === "configuration_error" || error.code === "authentication_error") {
    return { reply: null, error: "Lovable AI is not configured yet.", provider: PROVIDER };
  }
  if (error.code === "permission_denied") {
    return { reply: null, error: "Lovable AI access is unavailable for this workspace.", provider: PROVIDER };
  }
  if (error.code === "timeout" || error.code === "cancelled") {
    return { reply: null, error: "Lovable AI took too long to answer. Try again.", provider: PROVIDER };
  }
  return { reply: null, error: "The assistant couldn't answer right now.", provider: PROVIDER };
}

export async function askAssistant(messages: ChatMsg[]): Promise<AssistantResult> {
  const last = messages[messages.length - 1];
  if (last?.role === "user" && TRADE_INTENT.test(last.content)) return { reply: REFUSAL, error: null, provider: null };
  let ctx: string;
  try { ctx = await snapshot(); } catch {
    return { reply: null, error: "Research evidence is unavailable. Try again when the desk reconnects.", provider: null };
  }
  const instructions = `${SYSTEM}\nDESK STATE (JSON):\n${ctx}`;
  const msgs = messages.slice(-MAX_MESSAGES);
  try {
    const response = await generateResponse({
      model: MODEL,
      instructions,
      input: msgs,
      max_output_tokens: MAX_TOKENS,
      reasoning: { effort: "low" },
    }, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const content = response.output.flatMap((item) => item.type === "message" ? item.content : []);
    const refusal = content.find((part) => part.type === "refusal")?.refusal.trim();
    if (refusal) return { reply: refusal, error: null, provider: PROVIDER };
    const text = content.filter((part) => part.type === "output_text").map((part) => part.text).join("\n").trim();
    return text
      ? { reply: text, error: null, provider: PROVIDER }
      : { reply: null, error: "No response from the assistant.", provider: PROVIDER };
  } catch (error) {
    if (error instanceof GatewayError) return failure(error);
    console.error("assistant gateway failure");
    return { reply: null, error: "The assistant couldn't be reached.", provider: PROVIDER };
  }
}
