import { useEffect, useRef } from "react";
import { getAsset, type AssetId } from "@/lib/desk/assets";
import type { ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";

export function isNewEnterSignal(previousSignal: string | undefined, currentSignal: string): boolean {
  return (currentSignal === "ENTER YES" || currentSignal === "ENTER NO") && previousSignal !== currentSignal;
}

function playAlertTone(up: boolean) {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = up ? 880 : 440;
    gain.gain.setValueAtTime(0.08, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.35);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.36);
    oscillator.onended = () => void context.close();
  } catch {
    // Audio may be unavailable or blocked by the browser.
  }
}

/**
 * Notifies once when an asset transitions into a new ENTER signal.
 * The first populated snapshot is a baseline, so opening/reloading the desk
 * never creates a stale notification. This requires the dashboard page to run.
 */
export function useSignalNotifier(
  markets: MarketView[],
  forecasts: Partial<Record<AssetId, ForecastResult>>,
  enabled: boolean,
  sound: boolean,
) {
  const previous = useRef<Map<string, string>>(new Map());
  const initialized = useRef(false);

  useEffect(() => {
    if (!markets.length) return;

    if (!initialized.current) {
      for (const market of markets) {
        previous.current.set(market.ticker, forecasts[market.asset]?.signal ?? "NO SIGNAL");
      }
      initialized.current = true;
      return;
    }

    for (const market of markets) {
      const result = forecasts[market.asset];
      const signal = result?.signal ?? "NO SIGNAL";
      const prior = previous.current.get(market.ticker);
      const isNewEntry = isNewEnterSignal(prior, signal);

      if (isNewEntry) {
        if (sound) playAlertTone(signal === "ENTER YES");
        if (enabled && typeof Notification !== "undefined" && Notification.permission === "granted") {
          const edge = result?.netEdge;
          const edgeText = edge == null ? "Net edge unavailable" : `Net edge: ${(edge * 100).toFixed(1)}%`;
          const label = getAsset(market.asset).label;
          try {
            new Notification(`${label}: ${signal}`, {
              body: `${market.ticker} · ${edgeText}\\nPAPER / RESEARCH ONLY — no order placed`,
              tag: `${market.ticker}:${signal}`,
            });
          } catch {
            // Permission can be revoked by the browser between checks.
          }
        }
      }

      previous.current.set(market.ticker, signal);
    }

    // Keep the ref bounded if the market universe changes over time.
    if (previous.current.size > 40) {
      const active = new Set(markets.map((market) => market.ticker));
      previous.current = new Map([...previous.current].filter(([ticker]) => active.has(ticker)));
    }
  }, [markets, forecasts, enabled, sound]);
}
