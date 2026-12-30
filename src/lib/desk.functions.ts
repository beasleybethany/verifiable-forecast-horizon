import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ASSET_IDS, getAsset, type AssetId } from "./desk/assets";
import type { Candle, DeskState } from "./desk/types";
import { NO_GUARDS, type Guards } from "./desk/forecast";
import { readKalshiAuthStatus, kalshiPublicCooldownMs } from "./kalshi.server";
import { krakenBars } from "./spot.server";
import { closedCandles, hasFreshLookback } from "./desk/candle-integrity";
import { loadMarkets } from "./desk/markets.server";

// Keep rich operational reasons on the worker. Presence still controls the same gates.
function publicGuard(input: Guards): Guards {
  const m = input.model;
  return {
    model: m ? {
      id: m.id, version: m.version, status: m.status, validated: m.validated, brier: m.brier,
      params: {
        featureVersion: m.params.featureVersion, featureNames: m.params.featureNames,
        mean: m.params.mean, std: m.params.std, w: m.params.w, b: m.params.b,
        iso: { x: m.params.iso.x, y: m.params.iso.y },
        regime: { sigma: m.params.regime.sigma, vol30: m.params.regime.vol30 },
      },
    } : null,
    ...(input.modelRejected === undefined ? {} : { modelRejected: input.modelRejected }),
    modelNote: input.modelRejected ? "Stored model validation data is invalid."
      : m?.validated && m.status === "current_production" ? "Current model passed its recorded validation."
      : m ? "No current validated model is available."
      : input.modelNote === NO_GUARDS.modelNote ? NO_GUARDS.modelNote : "Collecting history for a validated model.",
    blockingError: input.blockingError ? "A data-integrity safeguard blocked the signal." : null,
    driftAlert: input.driftAlert ? "A model-drift safeguard blocked the signal." : null,
    accuracyBreaker: input.accuracyBreaker ? "A recent-accuracy safeguard blocked the signal." : null,
    feeVerified: input.feeVerified,
  };
}

// Public dashboard reads must not invoke checkpoint or settlement writers.
// The authenticated scheduled worker owns those operations and their lease.
async function readDeskState(asset?: AssetId): Promise<DeskState> {
  const t0 = Date.now();
  const errors: string[] = [];
  const marketErrors: string[] = [];
  readKalshiAuthStatus();
  const marketRead = loadMarkets(t0, marketErrors, asset ?? "all").catch(() => {
    marketErrors.push("Market snapshot unavailable");
    return { views: [], signed: false };
  });
  // Independent database reads should not consume the freshly received quote's
  // lifetime. A cold fee refresh still waits for the market read.
  const guardRead = (async () => {
    const guards: Record<string, Guards> = {};
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { loadGuards } = await import("./desk/guards.server");
      const loadedGuards = await loadGuards(supabaseAdmin, 15_000, marketRead, asset ? [asset] : ASSET_IDS);
      for (const id of asset ? [asset] : ASSET_IDS) {
        const guard = loadedGuards[id];
        if (guard) guards[id] = publicGuard(guard);
      }
      return {guards, unavailable:false};
    } catch {
      return {guards, unavailable:true};
    }
  })();
  const [loaded, guardResult] = await Promise.all([marketRead, guardRead]);
  const kalshiAuth = readKalshiAuthStatus();
  if (marketErrors.length) errors.push("One or more market reads were unavailable.");
  if (guardResult.unavailable) errors.push("Safety guard data unavailable");
  const {guards} = guardResult;
  for (const m of loaded.views) guards[m.asset] ??= NO_GUARDS;
  return { type: "state", serverNow: Date.now(), kalshiAuth, signedRequests: loaded.signed, markets: loaded.views, guards, errors, marketCooldownMs: kalshiPublicCooldownMs(), latencyMs: Date.now() - t0, checkpointsWritten: 0, settlementsWritten: 0 };
}

export const getDeskState = createServerFn({ method: "GET" }).handler(() => readDeskState());

// The single-asset Forecast view need not discover every other market before
// showing the user a fresh verified quote. No changed freshness or gate logic.
export const getSelectedDeskState = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ asset: z.enum(ASSET_IDS) }).parse(data))
  .handler(({ data }) => readDeskState(data.asset));

export const getCandles = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ asset: z.enum(["BTC", "ETH", "SOL", "XRP", "DOGE", "GOLD", "SILVER", "OIL"]) }).parse(d))
  .handler(async ({ data }): Promise<{ candles: Candle[]; closed: Candle[]; source: string | null; error: string | null }> => {
    const a = getAsset(data.asset);
    if (a.kind !== "crypto") return { candles: [], closed: [], source: null, error: "No spot price feed connected for this commodity" };
    try {
      const k = await krakenBars(a, Date.now());
      const closed = k.bars.slice(-120);
      if (!hasFreshLookback(closed, Date.now())) throw new Error("Kraken closed candle lookback unavailable");
      return { candles: k.current ? [...closed, k.current] : closed, closed, source: "Kraken 1m", error: null };
    } catch {
      try {
        // Read persisted provider evidence; dashboard traffic must not bypass the
        // scheduled worker\x27s Coinbase historical rate-limit cooldown.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const read = await supabaseAdmin.from("candles").select("t,o,h,l,c,v").eq("asset", a.id).eq("source", "coinbase").order("t", { ascending: false }).limit(120);
        if (read.error || !read.data) throw new Error("Stored history unavailable");
        const cs = closedCandles(read.data.map(row => ({ t: Date.parse(row.t), o: Number(row.o), h: Number(row.h), l: Number(row.l), c: Number(row.c), v: Number(row.v) })), Date.now());
        if (!hasFreshLookback(cs, Date.now())) throw new Error("Stored history stale or incomplete");
        return { candles: cs, closed: cs, source: "Stored Coinbase 1m", error: null };
      } catch {
        return { candles: [], closed: [], source: null, error: "No fresh verified closed candle lookback" };
      }
    }
  });
