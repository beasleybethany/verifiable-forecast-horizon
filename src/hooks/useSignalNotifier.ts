import { useEffect, useRef } from "react";
import { isQuietTime } from "@/lib/desk/experience-preferences";
import { getAsset, type AssetId } from "@/lib/desk/assets";
import type { ForecastResult } from "@/lib/desk/forecast";
import type { MarketView } from "@/lib/desk/types";

export function isNewEnterSignal(previousSignal: string | undefined, currentSignal: string): boolean {
  return (currentSignal === "ENTER YES" || currentSignal === "ENTER NO") && previousSignal !== currentSignal;
}

async function showSignalNotification(title: string, options: NotificationOptions) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, options);
      return;
    } catch {
      // Fall back to the page notification where supported.
    }
  }
  try { new Notification(title, options); } catch { /* Browser may block page notifications. */ }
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
  quiet = true,
) {
  const previous = useRef<Map<string, string>>(new Map());
  const initialized = useRef(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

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

      if (isNewEntry && !(quiet && isQuietTime(Date.now()))) {
        if (sound) playAlertTone(signal === "ENTER YES");
        if (enabled) {
          const edge = result?.netEdge;
          const edgeText = edge == null ? "Net edge unavailable" : `Net edge: ${(edge * 100).toFixed(1)}%`;
          const label = getAsset(market.asset).label;
          void showSignalNotification(`${label}: ${signal}`, {
            body: `${market.ticker} · ${edgeText}\nPAPER / RESEARCH ONLY — no order placed`,
            tag: `${market.ticker}:${signal}`,
          });
        }
      }

      previous.current.set(market.ticker, signal);
    }

    // Keep the ref bounded if the market universe changes over time.
    if (previous.current.size > 40) {
      const active = new Set(markets.map((market) => market.ticker));
      previous.current = new Map([...previous.current].filter(([ticker]) => active.has(ticker)));
    }
  }, [markets, forecasts, enabled, sound, quiet]);
}
