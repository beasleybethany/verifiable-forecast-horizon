// Server-only Telegram research alerts. Never import this module into browser code.
import { getAsset } from "./assets";
import { hasVerifiedContractFee } from "./contract-fees";
import { DEFAULT_CONFIG, forecast, hasFreshMarketQuote, MIN_NET_EDGE, NO_GUARDS, type Guards } from "./forecast";
import type { MarketView } from "./types";
import type { Admin } from "./server/admin";
import { serverEvidence, type Evidence } from "../spot.server";

let lastDispatchAt = 0;
let dispatchInFlight: Promise<void> | null = null;
const DISPATCH_INTERVAL_MS = 30_000;
const MAX_ATTEMPTS = 3;
const SENDING_STALE_MS = 90_000;

type AlertRow = {
  id: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  updated_at: string;
};

function telegramCredentials() {
  const token = process.env["TELEGRAM_BOT_TOKEN_ROTATED"]?.trim() ?? "";
  const chatId = process.env["TELEGRAM_TARGET_CHAT_ID"]?.trim() ?? "";
  // Require the standard Bot API token shape and a numeric personal/group chat ID.
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token) || !/^-?\d{1,20}$/.test(chatId)) return null;
  return { token, chatId };
}

async function sendTelegram(token: string, chatId: string, text: string): Promise<string | null> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8_000),
    });
    const payload = await response.json() as { ok?: boolean; result?: { message_id?: number } };
    if (!response.ok || payload.ok !== true || payload.result?.message_id == null) return null;
    return String(payload.result.message_id);
  } catch {
    // Do not log request URLs or errors; they can contain the bot token.
    return null;
  }
}

export function isEligibleTelegramSignal(
  market: MarketView,
  result: ReturnType<typeof forecast>,
  guards: Guards,
  observedAt = Date.now(),
): boolean {
  return hasFreshMarketQuote(market.fetchedAt, observedAt) &&
    getAsset(market.asset).kind === "crypto" &&
    market.mappingVerified &&
    guards.feeVerified &&
    hasVerifiedContractFee(market.feeEvidence, market, observedAt) &&
    !!guards.model?.validated &&
    guards.model.status === "current_production" &&
    result.modelValidated &&
    result.gate === null &&
    result.inTargetWindow &&
    result.quality !== "LOW" &&
    (result.signal === "ENTER YES" || result.signal === "ENTER NO") &&
    result.netEdge != null &&
    result.netEdge >= MIN_NET_EDGE;
}

/** Formats only server-verified signal fields; it performs no eligibility decision. */
export function formatTelegramAlertMessage(
  market: Pick<MarketView, "asset" | "ticker" | "windowEnd">,
  result: Pick<ReturnType<typeof forecast>, "signal" | "netEdge">,
  observedAt: number,
): string {
  const edge = result.netEdge == null ? "unavailable" : `+${(result.netEdge * 100).toFixed(1)}%`;
  return [
    `KALSHI RESEARCH SIGNAL — ${market.asset}`,
    market.ticker,
    `${result.signal} · net edge ${edge}`,
    `Window closes: ${new Date(market.windowEnd).toISOString()}`,
    `Observed: ${new Date(observedAt).toISOString()}`,
    "PAPER / RESEARCH ONLY — no order placed.",
  ].join("\n");
}

async function dispatchOne(
  admin: Admin,
  token: string,
  chatId: string,
  market: MarketView,
  guards: Guards,
  now: number,
) {
  const asset = getAsset(market.asset);
  if (asset.kind !== "crypto" || !market.mappingVerified) return;
  if (!guards.feeVerified || !guards.model?.validated || guards.model.status !== "current_production") return;

  let evidence: Evidence;
  try {
    evidence = await serverEvidence(asset, now);
  } catch {
    return;
  }

  // Recompute on the server using the completion time of the evidence, not the
  // earlier worker scheduling time. Never accept a browser-supplied signal or edge.
  const observedAt = evidence.observedAt;
  const result = forecast({ market, config: DEFAULT_CONFIG, live: evidence.live, guards, now: observedAt });
  if (!isEligibleTelegramSignal(market, result, guards, observedAt) || result.netEdge == null) return;

  const signal = result.signal;
  const { error: insertError } = await admin.from("telegram_alerts").insert({
    ticker: market.ticker,
    asset: market.asset,
    signal,
    net_edge: result.netEdge,
  });
  if (insertError && insertError.code !== "23505") return;

  const { data: row, error: lookupError } = await admin
    .from("telegram_alerts")
    .select("id,status,attempts,next_attempt_at,updated_at")
    .eq("ticker", market.ticker)
    .eq("signal", signal)
    .maybeSingle();
  if (lookupError || !row) return;

  const alert = row as AlertRow;
  if (alert.status === "sent" || alert.attempts >= MAX_ATTEMPTS) return;
  if (alert.status === "sending") {
    if (Date.parse(alert.updated_at) > now - SENDING_STALE_MS) return;
    await admin.from("telegram_alerts")
      .update({ status: "failed", next_attempt_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() })
      .eq("id", alert.id)
      .eq("status", "sending");
  } else if (Date.parse(alert.next_attempt_at) > now) {
    return;
  }

  // The conditional update is the cross-instance claim: only one request can move
  // a pending/failed row into sending at a time.
  const { data: claim, error: claimError } = await admin
    .from("telegram_alerts")
    .update({ status: "sending", attempts: alert.attempts + 1, updated_at: new Date(now).toISOString(), last_error: null })
    .eq("id", alert.id)
    .in("status", ["pending", "failed"])
    .lte("next_attempt_at", new Date(now).toISOString())
    .select("id,attempts")
    .maybeSingle();
  if (claimError || !claim) return;

  const message = formatTelegramAlertMessage(market, result, observedAt);
  const messageId = await sendTelegram(token, chatId, message);
  if (messageId) {
    await admin.from("telegram_alerts").update({
      status: "sent",
      telegram_message_id: messageId,
      sent_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_error: null,
    }).eq("id", alert.id).eq("status", "sending");
    return;
  }

  const attempts = Number(claim.attempts ?? alert.attempts + 1);
  const delay = Math.min(300_000, 30_000 * 2 ** Math.max(0, attempts - 1));
  await admin.from("telegram_alerts").update({
    status: "failed",
    last_error: "Telegram delivery failed",
    next_attempt_at: new Date(Date.now() + delay).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", alert.id).eq("status", "sending");
}

/**
 * Called only by the authenticated background worker after its health and
 * freshness gates pass; dashboard state reads do not dispatch Telegram alerts.
 */
export async function maybeDispatchTelegramAlerts(
  admin: Admin,
  markets: MarketView[],
  guardsByAsset: Record<string, Guards>,
  now: number,
): Promise<void> {
  const credentials = telegramCredentials();
  if (!credentials) return;
  if (dispatchInFlight) return dispatchInFlight;
  if (now - lastDispatchAt < DISPATCH_INTERVAL_MS) return;

  lastDispatchAt = now;
  dispatchInFlight = Promise.all(markets.map((market) =>
    dispatchOne(admin, credentials.token, credentials.chatId, market, guardsByAsset[market.asset] ?? NO_GUARDS, now)
      .catch(() => undefined),
  )).then(() => undefined).finally(() => { dispatchInFlight = null; });
  return dispatchInFlight;
}
