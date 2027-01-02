import { useEffect, useRef, useState } from "react";
import { ASSETS, type AssetId } from "@/lib/desk/assets";
import { CRITICAL_FEED_MAX_AGE_SEC, ema } from "@/lib/desk/forecast";
import { hasAgreedPrices, isFreshExchangeEvent } from "@/lib/desk/feed-health";
import { startResilientSocket } from "@/lib/desk/resilient-socket";
import { normalize, type FeedSource, type Tick } from "@/lib/desk/normalizeFeed";
import type { Candle } from "@/lib/desk/types";
import { EMPTY_BTC_PROXY, observeBtcProxy, type BtcProxyState } from "@/lib/desk/btc-settlement-proxy";

const LIVE_MS = CRITICAL_FEED_MAX_AGE_SEC * 1000;
const FLOW_MS = 60000;
const tradeKey = (t: Tick) => t.source + ":" + t.id;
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
  /** Separate strictly sampled BTC research proxy; not a forecast feature. */
  btcSettlementProxy?: BtcProxyState;
  flow: { buyQty: number; sellQty: number; imbalance: number | null };
  lastTickAt: number | null;
}
export interface FeedStatus { source: FeedSource; connected: boolean; reconnects: number }

interface AssetState {
  last: Partial<Record<FeedSource, { price: number; at: number; recvAt: number; tradeId: string }>>;
  trades: Tick[];
  tradeKeys: Set<string>;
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
    subscribe: () => ({ type: "subscribe", product_ids: CRYPTO.map((a) => a.coinbase), channels: ["matches", "heartbeat"] }),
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
export function useSpotFeeds(candlesByAsset: Partial<Record<AssetId, Candle[]>>, enabled = true) {
  const store = useRef<Record<string, AssetState>>({});
  const [views, setViews] = useState<Partial<Record<AssetId, SpotView>>>({});
  const [feeds, setFeeds] = useState<FeedStatus[]>(FEEDS.map((f) => ({ source: f.source, connected: false, reconnects: 0 })));

  const get = (id: string): AssetState =>
    (store.current[id] ??= { last: {}, trades: [], tradeKeys: new Set(), composite: [], ema9: null, ema21: null, emaAt: null, seeded: false });

  // Seed time-aware EMAs from 1m candles so they are meaningful before many live ticks arrive.
  useEffect(() => {
    if (!enabled) return;
    for (const [id, candles] of Object.entries(candlesByAsset)) {
      const s = get(id);
      if (s.seeded || !candles?.length) continue;
      let e9: number | null = null;
      let e21: number | null = null;
      for (const c of candles) { e9 = ema(e9, c.c, 60000, 9 * 60000); e21 = ema(e21, c.c, 60000, 21 * 60000); }
      s.ema9 = e9; s.ema21 = e21; s.emaAt = (candles.at(-1)?.t ?? Date.now()) + 60000; s.seeded = true;
    }
  }, [candlesByAsset, enabled]);

  useEffect(() => {
    if (!enabled) {
      store.current = {};
      setViews({});
      setFeeds(FEEDS.map(f => ({ source: f.source, connected: false, reconnects: 0 })));
      return;
    }
    let btcProxy:BtcProxyState=EMPTY_BTC_PROXY;
    const resetBtcProxy=()=>{
      btcProxy=EMPTY_BTC_PROXY;
      setViews(previous=>previous.BTC?{...previous,BTC:{...previous.BTC,btcSettlementProxy:EMPTY_BTC_PROXY}}:previous);
    };
    // A suspended/hidden document cannot claim a continuous sequence. Reset
    // the research sample only; never refresh provider timestamps or sockets.
    document.addEventListener("visibilitychange",resetBtcProxy);
    window.addEventListener("pageshow",resetBtcProxy);
    const setConn = (source: FeedSource, connected: boolean, bump = false) =>
      setFeeds((prev) => prev.map((f) => (f.source === source ? { ...f, connected, reconnects: f.reconnects + (bump ? 1 : 0) } : f)));

    const onTick = (t: Tick) => {
      if (!Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.qty) || t.qty < 0) return false;
      const s = get(t.symbol);
      const now = Date.now();
      if (!isFreshExchangeEvent({ ageMs: 0, latencyMs: now - t.eventAt }, LIVE_MS)) return false;
      if (t.eventAt < (s.last[t.source]?.at ?? -Infinity) || s.tradeKeys.has(tradeKey(t))) return false;
      s.last[t.source] = { price: t.price, at: t.eventAt, recvAt: now, tradeId:t.id };
      s.trades.push(t);
      s.tradeKeys.add(tradeKey(t));
      const live = Object.values(s.last).filter((x) => x && isFreshExchangeEvent({ ageMs: now - x.recvAt, latencyMs: x.recvAt - x.at }, LIVE_MS)).map((x) => x!.price);
      const med = median(live);
      const spread = med && live.length >= 2 ? ((Math.max(...live) - Math.min(...live)) / med) * 100 : null;
      const critical = (["coinbase", "kraken"] as const).every(source => { const v = s.last[source]; return v != null && isFreshExchangeEvent({ ageMs: now - v.recvAt, latencyMs: v.recvAt - v.at }, LIVE_MS); });
      if (med != null && critical && hasAgreedPrices(spread)) {
        s.composite.push({ at: now, price: med });
        if (s.emaAt == null) { s.ema9 = med; s.ema21 = med; s.emaAt = now; }
        else {
          const dt = now - s.emaAt;
          s.ema9 = ema(s.ema9, med, dt, 9 * 60000);
          s.ema21 = ema(s.ema21, med, dt, 21 * 60000);
          s.emaAt = now;
        }
      }
      return true;
    };

    const disconnect = FEEDS.map(f => startResilientSocket({
      url: f.url,
      watchValidExchangeEvents: true,
      subscribe: ws => {
        if (f.source === "bitstamp") {
          for (const a of CRYPTO) if (a.bitstamp) ws.send(JSON.stringify({ event: "bts:subscribe", data: { channel: `live_trades_${a.bitstamp}` } }));
        } else ws.send(JSON.stringify(f.subscribe()));
      },
      onConnection: (connected, bump) => {
        if (!connected) {
          for (const state of Object.values(store.current)) delete state.last[f.source];
          if(f.source!=="bitstamp") resetBtcProxy();
          else {
            // An optional venue disconnect does not erase valid past samples,
            // but its prior price may not masquerade as a current observation.
            btcProxy={...btcProxy,current:null};
            const next=btcProxy;
            setViews(previous=>previous.BTC?{...previous,BTC:{...previous.BTC,btcSettlementProxy:next}}:previous);
          }
        }
        setConn(f.source, connected, bump);
      },
      onMessage: ev => {
        try {
          const m = JSON.parse(String(ev.data));
          let accepted = false;
          for (const t of normalize(f.source, m, f.map)) if (onTick(t)) accepted = true;
          return accepted;
        } catch { return false; /* malformed frames are not valid market events */ }
      },
    }));

    const id = setInterval(() => {
      const now = Date.now();
      const out: Partial<Record<AssetId, SpotView>> = {};
      for (const a of CRYPTO) {
        const s = get(a.id);
        if(a.id==="BTC") {
          btcProxy=document.visibilityState==="visible"?observeBtcProxy(btcProxy,Object.entries(s.last).flatMap(([source,value])=>value?[{
            source:source as FeedSource,price:value.price,tradeId:value.tradeId,eventAt:value.at,receivedAt:value.recvAt,
          }]:[]),now):EMPTY_BTC_PROXY;
        }
        s.trades = s.trades.filter((t) => {
          const retained = now - t.eventAt >= 0 && now - t.eventAt < FLOW_MS;
          if (!retained) s.tradeKeys.delete(tradeKey(t));
          return retained;
        });
        s.composite = s.composite.filter((c) => now - c.at < 60000);
        const srcs: SourceView[] = (Object.entries(s.last) as [FeedSource, { price: number; at: number; recvAt: number }][]).map(([source, v]) => ({
          source, price: v.price, ageMs: now - v.recvAt, latencyMs: v.recvAt - v.at,
          live: isFreshExchangeEvent({ ageMs: now - v.recvAt, latencyMs: v.recvAt - v.at }, LIVE_MS),
        }));
        const live = srcs.filter((x) => x.live).map((x) => x.price);
        const criticalFeedsLive = ["coinbase", "kraken"].every((source) =>
          srcs.some((x) => x.source === source && isFreshExchangeEvent(x, LIVE_MS)),
        );
        const med = median(live);
        const spread = med && live.length > 1 ? ((Math.max(...live) - Math.min(...live)) / med) * 100 : null;
        const buy = s.trades.filter((t) => t.side === "buy").reduce((x, t) => x + t.qty, 0);
        const sell = s.trades.filter((t) => t.side === "sell").reduce((x, t) => x + t.qty, 0);
        const lastTickAt = Math.max(0, ...srcs.map((x) => now - x.ageMs)) || null;
        out[a.id] = {
          median: med,
          spreadPct: spread,
          feedsLive: live.length,
          feedsTotal: FEEDS.length,
          sources: srcs.sort((x, y) => x.source.localeCompare(y.source)),
          healthy: criticalFeedsLive && hasAgreedPrices(spread) && live.length >= 2 && lastTickAt != null && now - lastTickAt < 10000,
          ema9: s.ema9,
          ema21: s.ema21,
          settleAvg60: s.composite.length ? s.composite.reduce((x, c) => x + c.price, 0) / s.composite.length : null,
          ...(a.id==="BTC"?{btcSettlementProxy:btcProxy}:{}),
          flow: { buyQty: buy, sellQty: sell, imbalance: buy + sell > 0 ? (buy - sell) / (buy + sell) : null },
          lastTickAt,
        };
      }
      setViews(out);
    }, 500);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange",resetBtcProxy);
      window.removeEventListener("pageshow",resetBtcProxy);
      disconnect.forEach(stop => stop());
    };
  }, [enabled]);

  return enabled ? { views, feeds } : { views: {}, feeds: [] };
}
