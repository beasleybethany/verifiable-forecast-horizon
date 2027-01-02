import { useCallback, useEffect, useRef, useState } from "react";
import { getDeskState, getSelectedDeskState } from "@/lib/desk.functions";
import type { AssetId } from "@/lib/desk/assets";
import type { DeskState, MarketView } from "@/lib/desk/types";

export type StreamStatus = "connecting" | "healthy" | "stale" | "paused";
const POLL_MS = 2000;
const STALE_MS = 4000;
const MAX_TIMER_MS = 2_147_483_647;

// App-session ordering only. Never claims globally monotonic server sequence.
export function isOlderDeskSnapshot(previous: DeskState | null, next: DeskState): boolean {
  if (!previous) return false;
  if (Number.isFinite(previous.serverNow) && Number.isFinite(next.serverNow) && next.serverNow < previous.serverNow) return true;
  return next.markets.some(market => {
    const prior = previous.markets.find(m => m.asset === market.asset);
    if (!prior) return false;
    if (Number.isFinite(market.windowStart) && Number.isFinite(prior.windowStart) && market.windowStart < prior.windowStart) return true;
    return market.ticker === prior.ticker && Number.isFinite(market.fetchedAt) &&
      Number.isFinite(prior.fetchedAt) && market.fetchedAt < prior.fetchedAt;
  });
}

export function marketPollDelay(cooldownMs: number | undefined): number {
  return typeof cooldownMs === "number" && Number.isFinite(cooldownMs) && cooldownMs > 0
    ? Math.min(MAX_TIMER_MS, Math.max(POLL_MS, Math.ceil(cooldownMs) + 250))
    : POLL_MS;
}

/**
 * Backend heartbeat: polls the server snapshot (public Kalshi market data and guard evidence).
 * Marks the stream stale when no snapshot arrives within 4s and backs off exponentially on failures.
 */
export function useBackendStream(enabled = true, selectedAsset?: AssetId) {
  const [snapshot, setSnapshot] = useState<{ state: DeskState | null; lastReceived: number | null; clockOffset: number; clientNow: number; lastObservedMarkets: Partial<Record<AssetId, MarketView>> }>({ state: null, lastReceived: null, clockOffset: 0, clientNow: 0, lastObservedMarkets: {} });
  const { state, lastReceived, clockOffset, clientNow } = snapshot;
  const [retry, setRetry] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const retryRef = useRef(0);
  const acceptedRef = useRef<DeskState | null>(null);
  const nextAllowedAt = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);
  const [rejectedSnapshots, setRejectedSnapshots] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setSnapshot({ state: null, lastReceived: null, clockOffset: 0, clientNow: Date.now(), lastObservedMarkets: {} });
      setLastError(null);
      retryRef.current = 0;
      setRetry(0);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delay: number) => {
      nextAllowedAt.current = Date.now() + delay;
      if (!cancelled) timer = setTimeout(tick, delay);
    };
    const tick = async () => {
      if (cancelled) return;
      // A selection change or pause cannot cancel an already dispatched
      // upstream read. Wait for that request (and its actual cooldown) rather
      // than starting another request from the new effect.
      if (inFlight.current) await inFlight.current;
      if (cancelled) return;
      const remaining = nextAllowedAt.current - Date.now();
      if (remaining > 0) {
        timer = setTimeout(tick, remaining);
        return;
      }
      const sent = Date.now();
      const request = (async () => {
        try {
          const s = await (selectedAsset ? getSelectedDeskState({ data: {asset:selectedAsset} }) : getDeskState());
          if (cancelled) {
            // Its market data belongs to the abandoned effect, but a provider
            // cooldown applies to every selection. Keep the real deadline.
            schedule(marketPollDelay(s.marketCooldownMs));
            return;
          }
          const recv = Date.now();
          if (isOlderDeskSnapshot(acceptedRef.current, s)) {
            setRejectedSnapshots(count => count + 1);
            setLastError("Older market snapshot ignored; waiting for newer evidence.");
            // Do not reset receipt time, refresh stale quote ages, or add requests
            // beyond the normal cadence. Honor either reported cooldown.
            schedule(Math.max(marketPollDelay(s.marketCooldownMs),
              marketPollDelay(acceptedRef.current?.marketCooldownMs)));
            return;
          }
          acceptedRef.current = s;
          // Apply quote, receipt clock and offset together. An older interval tick
          // must not temporarily classify the new quote as future-dated.
          setSnapshot(previous => ({
            state: s, lastReceived: recv, clockOffset: s.serverNow - (sent + recv) / 2, clientNow: recv,
            // Kept outside state.markets, so a failed read never recycles old
            // prices into the forecast engine. The display separately verifies
            // the round identity and expires the retained metadata at close.
            lastObservedMarkets: { ...previous.lastObservedMarkets, ...Object.fromEntries((s.markets ?? []).map(m => [m.asset,m])) },
          }));
          setLastError(null);
          retryRef.current = 0;
          setRetry(0);
          schedule(marketPollDelay(s.marketCooldownMs));
        } catch (e) {
          const wait = Math.min(30000, 1000 * 2 ** retryRef.current);
          // Preserve the retry delay even when the view changed mid-request.
          // Don't publish errors or update React state on a cancelled effect.
          if (!cancelled) {
            setLastError((e as Error).message);
            retryRef.current += 1;
            setRetry(retryRef.current);
          }
          schedule(wait);
        }
      })();
      inFlight.current = request;
      try { await request; }
      finally { if (inFlight.current === request) inFlight.current = null; }
    };
    // Re-enabling or switching scope waits for both the existing request and
    // the existing next-allowed time. It must never reset provider pacing.
    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [enabled, selectedAsset]);

  useEffect(() => {
    const updateClock = () => setSnapshot(previous => ({ ...previous, clientNow: Date.now() }));
    updateClock();
    // Read-only historical screens have no ticking prediction or active alert.
    // Avoid rendering the whole workspace four times per second when paused.
    const id = enabled ? setInterval(updateClock, 250) : undefined;
    // Mobile browsers can suspend timers or restore a page from back/forward
    // cache. Recompute wall time immediately, without refreshing receipt time
    // or initiating another upstream request (including during cooldown).
    document.addEventListener("visibilitychange", updateClock);
    window.addEventListener("pageshow", updateClock);
    return () => {
      if (id !== undefined) clearInterval(id);
      document.removeEventListener("visibilitychange", updateClock);
      window.removeEventListener("pageshow", updateClock);
    };
  }, [enabled]);

  const receiptAge = lastReceived === null ? Infinity : clientNow - lastReceived;
  const backendHealthy = enabled && receiptAge >= 0 && receiptAge < STALE_MS;
  const status: StreamStatus = !enabled ? "paused" : lastReceived == null ? "connecting" : backendHealthy ? "healthy" : "stale";
  const serverNow = useCallback(() => Date.now() + clockOffset, [clockOffset]);

  return { state: enabled ? state : null, lastObservedMarkets: enabled ? snapshot.lastObservedMarkets : {}, status, backendHealthy, lastReceived: enabled ? lastReceived : null, clockOffset, retry, lastError, rejectedSnapshots, now: clientNow + clockOffset, serverNow };
}
