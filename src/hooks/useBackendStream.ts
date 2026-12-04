import { useCallback, useEffect, useRef, useState } from "react";
import { fetchDeskSnapshot } from "@/lib/desk-snapshot";
import type { DeskState } from "@/lib/desk/types";

export type StreamStatus = "connecting" | "healthy" | "stale";
const POLL_MS = 2000;
const STALE_MS = 4000;

/**
 * Backend heartbeat: polls the server snapshot (live Kalshi data, signed with the account key).
 * Marks the stream stale when no snapshot arrives within 4s and backs off exponentially on failures.
 */
export function useBackendStream() {
  const [state, setState] = useState<DeskState | null>(null);
  const [lastReceived, setLastReceived] = useState<number | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [now, setNow] = useState(() => 0);
  const retryRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const sent = Date.now();
      try {
        const s = await fetchDeskSnapshot();
        if (cancelled) return;
        const recv = Date.now();
        setClockOffset(s.serverNow - (sent + recv) / 2);
        setState(s);
        setLastReceived(recv);
        setLastError(null);
        retryRef.current = 0;
        setRetry(0);
        timer = setTimeout(tick, POLL_MS);
      } catch (e) {
        if (cancelled) return;
        setLastError((e as Error).message);
        const wait = Math.min(30000, 1000 * 2 ** retryRef.current);
        retryRef.current += 1;
        setRetry(retryRef.current);
        timer = setTimeout(tick, wait);
      }
    };
    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, []);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const backendHealthy = lastReceived != null && now - lastReceived < STALE_MS;
  const status: StreamStatus = lastReceived == null && lastError == null ? "connecting" : backendHealthy ? "healthy" : "stale";
  const serverNow = useCallback(() => Date.now() + clockOffset, [clockOffset]);

  return { state, status, backendHealthy, lastReceived, clockOffset, retry, lastError, now: now + clockOffset, serverNow };
}
