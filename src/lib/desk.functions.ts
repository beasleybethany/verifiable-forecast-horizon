import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ASSETS, getAsset, type AssetConfig } from "./desk/assets";
import type { Candle, DeskState, MarketView } from "./desk/types";
import { DEFAULT_CONFIG, MARKS, MODEL_VERSION, dueMark, forecast, verifyRules } from "./desk/forecast";
import { checkKalshiAuth, kalshiGet, sha256Hex } from "./kalshi.server";
import { coinbaseCandles, serverPriceInput } from "./spot.server";

interface RawMarket {
  ticker: string;
  title?: string;
  status: string;
  market_type?: string;
  strike_type?: string;
  open_time: string;
  close_time: string;
  floor_strike?: number | null;
  yes_ask_dollars?: string;
  no_ask_dollars?: string;
  yes_bid_dollars?: string;
  no_bid_dollars?: string;
  yes_ask_size_fp?: string;
  volume_fp?: string;
  rules_primary?: string;
  rules_secondary?: string;
  yes_sub_title?: string;
  no_sub_title?: string;
  result?: string;
  settlement_value_dollars?: string;
  settlement_bounds_type?: string;
  expiration_value?: string;
}

const num = (v: string | number | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const ask = (v: string | undefined) => {
  const n = num(v);
  return n != null && n > 0 && n < 1 ? n : null;
};

// Isolate-local cache of the current window's tickers: an optimization only, never the source of truth.
const tickerCache = new Map<string, { ticker: string; windowEnd: number }>();
let lastSettleRun = 0;
let lastIncidentAt = 0;

async function toView(m: RawMarket, asset: AssetConfig, url: string): Promise<MarketView> {
  const rulesSha256 = await sha256Hex(JSON.stringify([m.rules_primary, m.rules_secondary, m.yes_sub_title, m.no_sub_title]));
  const v = verifyRules(m, asset.series);
  return {
    asset: asset.id,
    series: asset.series,
    ticker: m.ticker,
    title: m.title ?? m.ticker,
    status: m.status,
    windowStart: Date.parse(m.open_time),
    windowEnd: Date.parse(m.close_time),
    reference: num(m.floor_strike),
    yesAsk: ask(m.yes_ask_dollars),
    noAsk: ask(m.no_ask_dollars),
    yesBid: ask(m.yes_bid_dollars),
    noBid: ask(m.no_bid_dollars),
    yesAskSize: num(m.yes_ask_size_fp),
    volume: num(m.volume_fp),
    rulesPrimary: m.rules_primary ?? "",
    rulesSha256,
    yesDirection: v.yesDirection,
    mappingVerified: v.yesDirection != null && (m.status === "active" || m.status === "open"),
    verificationNote: v.note,
    settlementIndex: asset.settlementIndex,
    settlementAvgSec: asset.settlementAvgSec,
    sourceUrl: url,
    fetchedAt: Date.now(),
  };
}

async function loadMarkets(now: number, errors: string[]): Promise<{ views: MarketView[]; signed: boolean }> {
  const cached = ASSETS.map((a) => tickerCache.get(a.series)).filter((c): c is { ticker: string; windowEnd: number } => !!c && c.windowEnd > now);
  const raws = new Map<string, { m: RawMarket; url: string }>();
  let signed = false;
  if (cached.length) {
    try {
      const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?tickers=${cached.map((c) => c.ticker).join(",")}`);
      signed ||= r.signed;
      for (const m of r.body.markets) {
        const a = ASSETS.find((x) => m.ticker.startsWith(`${x.series}-`));
        if (a && m.status !== "finalized" && m.status !== "settled") raws.set(a.series, { m, url: r.url });
      }
    } catch (e) {
      errors.push(`Kalshi batch: ${(e as Error).message}`);
    }
  }
  const missing = ASSETS.filter((a) => !raws.has(a.series));
  await Promise.all(
    missing.map(async (a) => {
      try {
        const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?series_ticker=${a.series}&status=open&limit=5`);
        signed ||= r.signed;
        const open = r.body.markets
          .filter((m) => Date.parse(m.close_time) > now && Date.parse(m.open_time) <= now + 1000)
          .sort((x, y) => Date.parse(x.close_time) - Date.parse(y.close_time))[0];
        if (open) {
          raws.set(a.series, { m: open, url: `${r.url.split("?")[0]}/${open.ticker}` });
          tickerCache.set(a.series, { ticker: open.ticker, windowEnd: Date.parse(open.close_time) });
        }
      } catch (e) {
        errors.push(`${a.series}: ${(e as Error).message}`);
      }
    }),
  );
  const views = await Promise.all(
    ASSETS.flatMap((a) => {
      const r = raws.get(a.series);
      return r ? [toView(r.m, a, r.url)] : [];
    }),
  );
  return { views, signed };
}

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

async function recordCheckpoints(admin: Admin, views: MarketView[], now: number): Promise<number> {
  const live = views.filter((v) => v.mappingVerified && getAsset(v.asset).kind === "crypto");
  if (!live.length) return 0;
  const { data: existing } = await admin.from("records").select("ticker, minute").in("ticker", live.map((v) => v.ticker)).eq("kind", "prediction");
  const have = new Set((existing ?? []).map((r) => `${r.ticker}:${r.minute}`));
  const rows: Record<string, unknown>[] = [];
  for (const v of live) {
    const due = MARKS.map((minute) => ({ minute, d: dueMark(v.windowStart, minute, now) })).filter((x) => x.d && !have.has(`${v.ticker}:${x.minute}`));
    if (!due.length) continue;
    const asset = getAsset(v.asset);
    const onTime = due.filter((x) => !x.d!.missed);
    const evidence = onTime.length ? await serverPriceInput(asset).catch(() => null) : null;
    for (const { minute, d } of due) {
      const base = {
        ticker: v.ticker, asset: v.asset, kind: "prediction", minute,
        window_start: new Date(v.windowStart).toISOString(), window_end: new Date(v.windowEnd).toISOString(),
        scheduled_at: new Date(d!.scheduledAt).toISOString(), captured_at: new Date(now).toISOString(),
        model_version: MODEL_VERSION, yes_ask: v.yesAsk, no_ask: v.noAsk, reference: v.reference, rules_sha256: v.rulesSha256,
      };
      if (d!.missed || !evidence) {
        rows.push({ ...base, missed: true, signal: "NO BET", reason: d!.missed ? "Checkpoint missed: no capture within 5s grace" : "Spot evidence unavailable at checkpoint", quality: "LOW" });
        continue;
      }
      const f = forecast({ market: { ...v }, config: DEFAULT_CONFIG, prices: evidence.prices, now });
      const actionable = f.signal !== "NO BET";
      rows.push({
        ...base,
        missed: false,
        probability: f.pYes,
        edge: f.netEdge,
        signal: f.signal,
        reason: f.reason,
        quality: f.quality,
        direction: f.pUp == null ? null : f.pUp >= 0.5 ? "UP" : "DOWN",
        side: actionable ? f.side : null,
        entry_price: actionable ? (f.side === "YES" ? f.yesCost : f.noCost) : null,
        fees: actionable ? (f.side === "YES" ? f.yesFee : f.noFee) : null,
        spot: evidence.prices.median,
        inputs: { sources: evidence.sources, sigma: evidence.prices.sigmaPerSqrtSec, ema9: evidence.prices.ema9, ema21: evidence.prices.ema21, secondsLeft: f.secondsLeft, pUp: f.pUp },
      });
    }
  }
  if (!rows.length) return 0;
  const { error } = await admin.from("records").upsert(rows as never, { onConflict: "ticker,minute,kind", ignoreDuplicates: true });
  if (error) throw new Error(`records insert: ${error.message}`);
  return rows.length;
}

async function settlePending(admin: Admin, now: number): Promise<number> {
  if (now - lastSettleRun < 15_000) return 0;
  lastSettleRun = now;
  const { data: pending } = await admin
    .from("records")
    .select("id, ticker, side, entry_price, fees, direction, missed")
    .eq("official_result", "PENDING")
    .lt("window_end", new Date(now - 20_000).toISOString())
    .order("window_end", { ascending: true })
    .limit(200);
  if (!pending?.length) return 0;
  const tickers = [...new Set(pending.map((p) => p.ticker))].slice(0, 40);
  const r = await kalshiGet<{ markets: RawMarket[] }>(`/markets?tickers=${tickers.join(",")}`);
  let n = 0;
  for (const m of r.body.markets) {
    const finalized = m.market_type === "binary" && m.status === "finalized" && (m.result === "yes" || m.result === "no");
    if (!finalized) continue;
    if (m.settlement_bounds_type && m.settlement_bounds_type !== "default") continue;
    const sv = num(m.settlement_value_dollars);
    if (sv != null && sv !== (m.result === "yes" ? 1 : 0)) continue;
    const asset = ASSETS.find((a) => m.ticker.startsWith(`${a.series}-`));
    if (!asset) continue;
    const v = verifyRules(m, asset.series);
    if (!v.yesDirection) continue;
    const result = m.result === "yes" ? "YES" : "NO";
    const officialDirection = result === "YES" ? v.yesDirection : v.yesDirection === "UP" ? "DOWN" : "UP";
    const rulesSha256 = await sha256Hex(JSON.stringify([m.rules_primary, m.rules_secondary, m.yes_sub_title, m.no_sub_title]));
    await admin.from("oracle_audit").insert({ ticker: m.ticker, source_url: `${r.url.split("?")[0]}/${m.ticker}`, result, rules_sha256: rulesSha256, response: m as never });
    for (const p of pending.filter((x) => x.ticker === m.ticker)) {
      let net: number | null = null;
      if (p.side && p.entry_price != null && p.fees != null) {
        net = p.side === result ? 1 - p.entry_price - p.fees : -(p.entry_price + p.fees);
      }
      await admin.from("records").update({ official_result: result, official_direction: officialDirection, settled_at: new Date(now).toISOString(), net_pnl: net }).eq("id", p.id);
      n++;
    }
  }
  return n;
}

export const getDeskState = createServerFn({ method: "GET" }).handler(async (): Promise<DeskState> => {
  const t0 = Date.now();
  const errors: string[] = [];
  const [kalshiAuth, loaded] = await Promise.all([checkKalshiAuth(), loadMarkets(t0, errors)]);
  let checkpointsWritten = 0;
  let settlementsWritten = 0;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    checkpointsWritten = await recordCheckpoints(supabaseAdmin, loaded.views, Date.now()).catch((e) => { errors.push(`checkpoint: ${(e as Error).message}`); return 0; });
    settlementsWritten = await settlePending(supabaseAdmin, Date.now()).catch((e) => { errors.push(`settlement: ${(e as Error).message}`); return 0; });
    if (errors.length && Date.now() - lastIncidentAt > 60_000) {
      lastIncidentAt = Date.now();
      await supabaseAdmin.from("incidents").insert(errors.slice(0, 5).map((message) => ({ source: "desk", message: message.slice(0, 500) })));
    }
  } catch (e) {
    errors.push(`storage: ${(e as Error).message}`);
  }
  return {
    type: "state",
    serverNow: Date.now(),
    kalshiAuth,
    signedRequests: loaded.signed,
    markets: loaded.views,
    errors,
    latencyMs: Date.now() - t0,
    checkpointsWritten,
    settlementsWritten,
  };
});

export const getCandles = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ asset: z.enum(["BTC", "ETH", "SOL", "XRP", "DOGE", "GOLD", "SILVER", "OIL"]) }).parse(d))
  .handler(async ({ data }): Promise<{ candles: Candle[]; source: string | null; error: string | null }> => {
    const a = getAsset(data.asset);
    if (!a.coinbase) return { candles: [], source: null, error: "No spot price feed connected for this commodity" };
    try {
      return { candles: await coinbaseCandles(a.coinbase, 60), source: "Coinbase 1m", error: null };
    } catch (e) {
      return { candles: [], source: "Coinbase 1m", error: (e as Error).message };
    }
  });

