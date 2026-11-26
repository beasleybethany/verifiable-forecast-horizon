import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getAsset } from "./desk/assets";
import type { Candle, DeskState } from "./desk/types";
import { NO_GUARDS, type Guards } from "./desk/forecast";
import { checkKalshiAuth } from "./kalshi.server";
import { coinbaseCandles, krakenBars } from "./spot.server";
import { loadMarkets } from "./desk/markets.server";

let lastSettleRun = 0;

export const getDeskState = createServerFn({ method: "GET" }).handler(async (): Promise<DeskState> => {
  const t0 = Date.now();
  const errors: string[] = [];
  const [kalshiAuth, loaded] = await Promise.all([checkKalshiAuth(), loadMarkets(t0, errors)]);
  let checkpointsWritten = 0;
  let settlementsWritten = 0;
  let guards: Record<string, Guards> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadGuards } = await import("./desk/guards.server");
    const { recordCheckpoints } = await import("./desk/checkpoint.server");
    guards = await loadGuards(supabaseAdmin).catch((e) => { errors.push(`guards: ${(e as Error).message}`); return {}; });
    const { maybeDispatchTelegramAlerts } = await import("./desk/telegram.server");
    await maybeDispatchTelegramAlerts(supabaseAdmin, loaded.views, guards, Date.now()).catch(() => undefined);
    const cp = await recordCheckpoints(supabaseAdmin, loaded.views, Date.now(), guards).catch((e) => { errors.push(`checkpoint: ${(e as Error).message}`); return null; });
    checkpointsWritten = cp?.written ?? 0;
    if (Date.now() - lastSettleRun > 15_000) {
      lastSettleRun = Date.now();
      const { settlePending } = await import("./desk/settle.server");
      const st = await settlePending(supabaseAdmin, Date.now()).catch((e) => { errors.push(`settlement: ${(e as Error).message}`); return null; });
      settlementsWritten = st?.settled ?? 0;
    }
  } catch (e) {
    errors.push(`storage: ${(e as Error).message}`);
  }
  for (const m of loaded.views) guards[m.asset] ??= NO_GUARDS;
  return { type: "state", serverNow: Date.now(), kalshiAuth, signedRequests: loaded.signed, markets: loaded.views, guards, errors, latencyMs: Date.now() - t0, checkpointsWritten, settlementsWritten };
});

export const getCandles = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ asset: z.enum(["BTC", "ETH", "SOL", "XRP", "DOGE", "GOLD", "SILVER", "OIL"]) }).parse(d))
  .handler(async ({ data }): Promise<{ candles: Candle[]; closed: Candle[]; source: string | null; error: string | null }> => {
    const a = getAsset(data.asset);
    if (a.kind !== "crypto") return { candles: [], closed: [], source: null, error: "No spot price feed connected for this commodity" };
    try {
      const k = await krakenBars(a, Date.now());
      const closed = k.bars.slice(-120);
      return { candles: k.current ? [...closed, k.current] : closed, closed, source: "Kraken 1m", error: null };
    } catch {
      try {
        const cs = await coinbaseCandles(a.coinbase!, 120);
        return { candles: cs, closed: cs, source: "Coinbase 1m", error: null };
      } catch (e) {
        return { candles: [], closed: [], source: null, error: (e as Error).message };
      }
    }
  });
