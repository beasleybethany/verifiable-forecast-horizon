import { useEffect, useRef, useState } from "react";
import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { CRITICAL_FEED_MAX_AGE_SEC, ema } from "@/lib/desk/forecast";
import { isFreshCriticalFeed } from "@/lib/desk/feed-health";
import { reconnectDelayMs, isUsableStreamTick, streamSilent } from "@/lib/desk/stream-recovery";
import { normalize, type FeedSource, type Tick } from "@/lib/desk/normalizeFeed";
import type { Candle } from "@/lib/desk/types";

const LIVE_MS = CRITICAL_FEED_MAX_AGE_SEC * 1000;
const FLOW_MS = 60000;
const CRYPTO = ASSETS.filter((a) => a.kind === "crypto");

export interface SourceView { source: FeedSource; price: number; ageMs: number; latencyMs: number | null; live: boolean }
export interface SpotView {
  median: number | null;
  spreadPct: number | null;
  feedsLive: number;
  feedsTotal: number;
  sources: SourceView[];
  healthy: boolean;
  ema9: number | null;
  ema21: number | null;
  settleAvg60: number | null;
  flow: { buyQty: number; sellQty: number; imbalance: number | null };
  lastTickAt: number | null;
}
export interface FeedStatus { source: FeedSource; connected: boolean; reconnects: number }

interface AssetState {
  last: Partial<Record<FeedSource, { price: number; at: number; recvAt: number }>>;
  trades: Tick[];
  composite: { at: number; price: number }[];
  ema9: number | null;
  ema21: number | null;
  emaAt: number | null;
  seeded: boolean;
}

const mapOf = (key: "coinbase" | "kraken" | "bitstamp") =>
  Object.fromEntries(CRYPTO.flatMap((a) => (a[key] ? [[a[key] as string, a.id]] : [])));

const FEEDS: { source: FeedSource; url: string; subscribe: () => unknown; map: Record<string, string> }[] = [
  {
    source: "coinbase",
    url: "wss://ws-feed.exchange.coinbase.com",
    subscribe: () => ({ type: "subscribe", product_ids: CRYPTO.map((a) => a.coinbase), channels: ["matches"] }),
    map: mapOf("coinbase"),
  },
  {
    source: "kraken",
    url: "wss://ws.kraken.com/v2",
    subscribe: () => ({ method: "subscribe", params: { channel: "trade", symbol: CRYPTO.map((a) => a.kraken), snapshot: false } }),
    map: mapOf("kraken"),
  },
  {
    source: "bitstamp",
    url: "wss://ws.bitstamp.net",
    subscribe: () => null,
    map: mapOf("bitstamp"),
  },
];

function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

/** Live multi-exchange composite for every crypto asset, straight from public exchange websockets. */
export function useSpotFeeds(candlesByAsset: Partial<Record<AssetId, Candle[]>>) {
  const store = useRef<Record<string, AssetState>>({});
  const [views, setViews] = useState<Partial<Record<AssetId, SpotView>>>({});
  const [feeds, setFeeds] = useState<FeedStatus[]>(FEEDS.map((f) => ({ source: f.source, connected: false, reconnects: 0 })));

  const get = (id: string): AssetState =>
    (store.current[id] ??= { last: {}, trades: [], composite: [], ema9: null, ema21: null, emaAt: null, seeded: false });

  // Seed time-aware EMAs from 1m candles so they are meaningful before many live ticks arrive.
  useEffect(() => {
    for (const [id, candles] of Object.entries(candlesByAsset)) {
      const s = get(id);
      if (s.seeded || !candles?.length) continue;
      let e9: number | null = null;
      let e21: number | null = null;
      for (const c of candles) { e9 = ema(e9, c.c, 60000, 9 * 60000); e21 = ema(e21, c.c, 60000, 21 * 60000); }
      s.ema9 = e9; s.ema21 = e21; s.emaAt = (candles.at(-1)?.t ?? Date.now()) + 60000; s.seeded = true;
    }
  }, [candlesByAsset]);

  useEffect(() => {
    const sockets = new Set<WebSocket>();
    const watchdogs = new Set<ReturnType<typeof setInterval>>();
    const timers: ReturnType<typeof setTimeout>[] = [];
    let closed = false;
    const setConn = (source: FeedSource, connected: boolean, bump = false) =>
      setFeeds((prev) => prev.map((f) => (f.source === source ? { ...f, connected, reconnects: f.reconnects + (bump ? 1 : 0) } : f)));

    const onTick = (t: Tick) => {
      if (!Number.isFinite(t.price) || t.price <= 0) return;
      const s = get(t.symbol);
      const now = Date.now();
      s.last[t.source] = { price: t.price, at: t.eventAt, recvAt: now };
      s.trades.push(t);
      const live = Object.values(s.last).filter((x) => x && isFreshCriticalFeed({ ageMs: now - x.recvAt, latencyMs: x.recvAt - x.at }, LIVE_MS, 4000)).map((x) => x!.price);
      const med = median(live);
      if (med != null) {
        s.composite.push({ at: now, price: med });
        if (s.emaAt == null) { s.ema9 = med; s.ema21 = med; s.emaAt = now; }
        else {
          const dt = now - s.emaAt;
          s.ema9 = ema(s.ema9, med, dt, 9 * 60000);
          s.ema21 = ema(s.ema21, med, dt, 21 * 60000);
          s.emaAt = now;
        }
      }
    };

    const scheduleRetry = (f: (typeof FEEDS)[number], attempt: number) => {
      if (closed) return;
      setConn(f.source, false, true);
      timers.push(setTimeout(() => connect(f, attempt + 1), reconnectDelayMs(attempt)));
    };
    const connect = (f: (typeof FEEDS)[number], attempt: number) => {
      if (closed) return;
      let ws: WebSocket;
      try { ws = new WebSocket(f.url); }
      catch { scheduleRetry(f, attempt); return; }
      sockets.add(ws);
      const createdAt = Date.now();
      let openedAt: number | null = null;
      let lastUsableAt: number | null = null;
      let retryAttempt = attempt;
      // A successful handshake is not evidence of a working subscription.
      const watchdog = setInterval(() => {
        if (closed || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) return;
        const now = Date.now();
        if ((openedAt === null && now - createdAt > 15_000) ||
            (openedAt !== null && streamSilent(now, openedAt, lastUsableAt))) ws.close();
      }, 5_000);
      watchdogs.add(watchdog);
      ws.onopen = () => {
        openedAt = Date.now();
        setConn(f.source, true);
        try {
          if (f.source === "bitstamp") {
            for (const a of CRYPTO) if (a.bitstamp) ws.send(JSON.stringify({ event: "bts:subscribe", data: { channel: `live_trades_${a.bitstamp}` } }));
          } else {
            ws.send(JSON.stringify(f.subscribe()));
          }
        } catch { ws.close(); }
      };
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(String(ev.data));
          const receivedAt = Date.now();
          const ticks = normalize(f.source, m, f.map).filter(t => isUsableStreamTick(t, receivedAt, LIVE_MS));
          for (const t of ticks) onTick(t);
          if (ticks.length) {
            lastUsableAt = receivedAt;
            retryAttempt = 0; // Handshakes cannot clear accumulated failures.
          }
        } catch { /* Invalid frames cannot establish feed freshness. */ }
      };
      ws.onclose = () => {
        clearInterval(watchdog);
        watchdogs.delete(watchdog);
        sockets.delete(ws);
        scheduleRetry(f, retryAttempt);
      };
      ws.onerror = () => ws.close();
    };
        FEEDS.forEach((f) => connect(f, 0));

    const id = setInterval(() => {
      const now = Date.now();
      const out: Partial<Record<AssetId, SpotView>> = {};
      for (const a of CRYPTO) {
        const s = get(a.id);
        s.trades = s.trades.filter((t) => now - t.eventAt < FLOW_MS || now - t.eventAt < 0);
        s.composite = s.composite.filter((c) => now - c.at < 60000);
        const srcs: SourceView[] = (Object.entries(s.last) as [FeedSource, { price: number; at: number; recvAt: number }][]).map(([source, v]) => ({
          source, price: v.price, ageMs: now - v.recvAt, latencyMs: v.recvAt - v.at,
          live: isFreshCriticalFeed({ ageMs: now - v.recvAt, latencyMs: v.recvAt - v.at }, LIVE_MS, 4000),
        }));
        const live = srcs.filter((x) => x.live).map((x) => x.price);
        const criticalFeedsLive = ["coinbase", "kraken"].every((source) =>
          srcs.some((x) => x.source === source && isFreshCriticalFeed(x, LIVE_MS, 4000)),
        );
        const med = median(live);
        const buy = s.trades.filter((t) => t.side === "buy").reduce((x, t) => x + t.qty, 0);
        const sell = s.trades.filter((t) => t.side === "sell").reduce((x, t) => x + t.qty, 0);
        const lastTickAt = Math.max(0, ...srcs.map((x) => now - x.ageMs)) || null;
        out[a.id] = {
          median: med,
          spreadPct: med && live.length > 1 ? ((Math.max(...live) - Math.min(...live)) / med) * 100 : null,
          feedsLive: live.length,
          feedsTotal: FEEDS.length,
          sources: srcs.sort((x, y) => x.source.localeCompare(y.source)),
          healthy: criticalFeedsLive && live.length >= 2 && lastTickAt != null && now - lastTickAt < 10000,
          ema9: s.ema9,
          ema21: s.ema21,
          settleAvg60: s.composite.length ? s.composite.reduce((x, c) => x + c.price, 0) / s.composite.length : null,
          flow: { buyQty: buy, sellQty: sell, imbalance: buy + sell > 0 ? (buy - sell) / (buy + sell) : null },
          lastTickAt,
        };
      }
      setViews(out);
    }, 500);

    return () => {
      closed = true;
      clearInterval(id);
      timers.forEach(clearTimeout);
      watchdogs.forEach(clearInterval);
      sockets.forEach((s) => { s.onclose = null; s.close(); });
    };
  }, []);

  return { views, feeds };
}
