// Server-only Telegram research alerts. Never import this module into browser code.
import { getAsset } from "./assets";
import { DEFAULT_CONFIG, forecast, hasFreshMarketQuote, MIN_NET_EDGE, NO_GUARDS, type Guards } from "./forecast";
import type { MarketView } from "./types";
import type { Admin } from "./server/admin";
import { serverEvidence, type Evidence } from "../spot.server";
import { databaseAlertLedger, dispatchTelegram, telegramConfiguration } from "@/lib/alerts/telegram.server";

let lastDispatchAt = 0;
let dispatchInFlight: Promise<void> | null = null;
const DISPATCH_INTERVAL_MS = 30_000;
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

  // Share the durable one-notification-per-contract identity with the paper path.
  // A legacy historical send is not sent again, even if its direction changes.
  const previous = await admin.from("telegram_alerts").select("id").eq("ticker",market.ticker)
    .in("status",["sent","sending"]).limit(1).abortSignal(AbortSignal.timeout(2000));
  if (previous.error || previous.data?.length) return;
  await dispatchTelegram({eventId:`signal:window:${market.windowEnd}`,kind:"signal",text:formatTelegramAlertMessage(market,result,observedAt)},databaseAlertLedger(admin));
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
  const config = telegramConfiguration();
  if (!config.credentials || !config.automatic) return;
  if (dispatchInFlight) return dispatchInFlight;
  if (now - lastDispatchAt < DISPATCH_INTERVAL_MS) return;

  lastDispatchAt = now;
  dispatchInFlight = Promise.all(markets.map((market) =>
    dispatchOne(admin, market, guardsByAsset[market.asset] ?? NO_GUARDS, now)
      .catch(() => undefined),
  )).then(() => undefined).finally(() => { dispatchInFlight = null; });
  return dispatchInFlight;
}
