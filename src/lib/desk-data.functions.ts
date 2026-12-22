import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { projectValidationEvidence, type PublicValidationEvidence } from "./desk/validation-evidence";
import { projectHistoricalCoverage, type HistoricalCoverage } from "./desk/historical-coverage";
import { RECORD_COLUMNS, projectRecord, projectIncident, projectAudit, type PublicRecord, type PublicIncident, type PublicAudit } from "./desk/public-research";

export const getPublicTrackRecords = createServerFn({ method: "GET" }).handler(async (): Promise<PublicRecord[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const pageSize = 500;
    const rows: PublicRecord[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabaseAdmin.from("records")
        .select(RECORD_COLUMNS)
        .order("captured_at", { ascending: true }).order("id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error || !data) throw new Error("record read failed");
      rows.push(...data.map(projectRecord));
      if (data.length < pageSize) break;
    }
    return rows.reverse();
  } catch {
    // Public callers receive only an availability error, never DB details.
    throw new Error("Track record unavailable");
  }
});

export const getPublicDiagnostics = createServerFn({ method: "GET" }).handler(async (): Promise<{ incidents: PublicIncident[]; audits: PublicAudit[] }> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [inc, aud] = await Promise.all([
      supabaseAdmin.from("incidents").select("id, occurred_at").order("occurred_at", { ascending: false }).limit(20),
      supabaseAdmin.from("oracle_audit").select("id, ticker, received_at, result, rules_sha256, source_url").order("received_at", { ascending: false }).limit(10),
    ]);
    if (inc.error || aud.error || !inc.data || !aud.data) throw new Error("diagnostic read failed");
    return { incidents: inc.data.map(projectIncident), audits: aud.data.map(projectAudit) };
  } catch {
    throw new Error("Research diagnostics unavailable");
  }
});

export const getPublicHistoricalCoverage = createServerFn({ method: "GET" }).handler(async (): Promise<HistoricalCoverage> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("ingest_bounds");
    const projection = error ? null : projectHistoricalCoverage(data, Date.now());
    if (projection) return projection;
  } catch {
    // Do not return database details or raw provider diagnostics.
  }
  throw new Error("Stored candle history status unavailable");
});

export const getPublicValidationEvidence = createServerFn({ method: "GET" })
  .inputValidator((value) => z.object({ asset: z.enum(["BTC", "ETH", "SOL", "XRP", "DOGE", "GOLD", "SILVER", "OIL"]) }).parse(value))
  .handler(async ({ data }): Promise<PublicValidationEvidence | null> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const result = await supabaseAdmin.from("validation_runs")
        .select("ran_at,passed,n_samples,n_excluded,model_brier,baseline_brier,model_logloss,baseline_logloss,brier_improvement,folds,calibration")
        .eq("asset", data.asset)
        .order("ran_at", { ascending: false }).order("id", { ascending: false })
        .limit(1).maybeSingle();
      if (!result.error && !result.data) return null;
      const evidence = result.error ? null : projectValidationEvidence(result.data);
      if (evidence) return evidence;
    } catch {
      // Do not expose the backend error or raw validation payload.
    }
    throw new Error("Validation evidence unavailable");
  });

export const getExpandedCryptoMarkets = createServerFn({ method: "GET" }).handler(async () => {
  const { loadExpandedMarkets } = await import("./desk/expanded-coverage.server");
  return loadExpandedMarkets();
});

export const getPublicMarketFavorite = createServerFn({method:"GET"}).handler(async (): Promise<{active:boolean; rows: import("./desk/benchmark-readout").BenchmarkExportRow[]}> => {
  const { favoriteEnabled } = await import("./desk/market-favorite.server");
  if (!favoriteEnabled()) return {active:false as const,rows:[]};
  try {
    const {getAdmin} = await import("./desk/server/admin");
    const admin = await getAdmin();
    const {data,error} = await admin.from("market_favorite_paper")
      .select("asset,series,ticker,window_end,quote_at,captured_at,skip_reason,side,ask_units,fee_units,yes_bid_units,no_bid_units,official_result,pnl_units")
      .order("window_start",{ascending:false}).order("series",{ascending:true}).limit(500)
      .abortSignal(AbortSignal.timeout(8000));
    if (error || !data) throw new Error("Benchmark history unavailable");
    return {active:true as const,rows:data};
  } catch {
    throw new Error("Market-favorite results unavailable");
  }
});

/** The Minute Intelligence panel uses the actual paper-worker checkpoint ledger. */
export const getPublicAssetCheckpoints = createServerFn({method:"GET"})
  .inputValidator((value)=>z.enum(["BTC","ETH","SOL","XRP","DOGE"]).parse(value))
  .handler(async ({data:asset}): Promise<PublicRecord[]> => {
    try {
      const {getAdmin} = await import("./desk/server/admin");
      const {data,error} = await (await getAdmin()).from("records").select(RECORD_COLUMNS)
        .eq("asset",asset).eq("kind","prediction").in("minute",[3,6,9,12])
        .order("window_end",{ascending:false}).order("captured_at",{ascending:false})
        .limit(64).abortSignal(AbortSignal.timeout(8000));
      if (error || !data) throw new Error("Checkpoint history unavailable");
      return data.map(projectRecord);
    } catch {
      throw new Error("Checkpoint history unavailable");
    }
  });

/** Archive reads are independent of incident diagnostics. */
export const getPublicSettlementEvidence = createServerFn({method:"GET"}).handler(async (): Promise<PublicAudit[]> => {
  try {
    const {getAdmin} = await import("./desk/server/admin");
    const {data,error} = await (await getAdmin()).from("oracle_audit")
      .select("id,ticker,received_at,result,rules_sha256,source_url,response")
      .order("received_at",{ascending:false}).order("id",{ascending:false}).limit(40)
      .abortSignal(AbortSignal.timeout(8000));
    if (error || !data) throw new Error("Archive unavailable");
    return data.map(projectAudit);
  } catch {
    throw new Error("Settlement evidence unavailable");
  }
});
