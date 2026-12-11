import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getAsset } from "./desk/assets";
import { readDeskState } from "./desk-state.server";
import type { Candle } from "./desk/types";
import { coinbaseCandles, krakenBars } from "./spot.server";

export const getDeskState = createServerFn({ method: "GET" }).handler(async () => readDeskState());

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
