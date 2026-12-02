import { createServerFn } from "@tanstack/react-start";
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
