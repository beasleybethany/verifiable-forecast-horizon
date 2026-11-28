import type { Tables } from "@/integrations/supabase/types";

export const RECORD_COLUMNS = "id,asset,ticker,kind,minute,window_start,window_end,captured_at,missed,direction,signal,side,entry_price,fees,net_pnl,official_result,official_direction,probability,edge,yes_ask,no_ask,spot,reference,rules_sha256,model_version,inputs" as const;
type SelectedRecord = Pick<Tables<"records">, "id" | "asset" | "ticker" | "kind" | "minute" | "window_start" | "window_end" | "captured_at" | "missed" | "direction" | "signal" | "side" | "entry_price" | "fees" | "net_pnl" | "official_result" | "official_direction" | "probability" | "edge" | "yes_ask" | "no_ask" | "spot" | "reference" | "rules_sha256" | "model_version" | "inputs">;
export type PublicRecord = SelectedRecord;

// Keep the displayed/exported fields, but never send provider input payloads,
// internal model features, or arbitrary extra fields to the browser.
export function projectRecord(row: SelectedRecord): PublicRecord {
  const p = row.inputs && typeof row.inputs === "object" && !Array.isArray(row.inputs) ? row.inputs["pUp"] : null;
  return {
    id: row.id,
    asset: row.asset,
    ticker: row.ticker,
    kind: row.kind,
    minute: row.minute,
    window_start: row.window_start,
    window_end: row.window_end,
    captured_at: row.captured_at,
    missed: row.missed,
    direction: row.direction,
    signal: row.signal,
    side: row.side,
    entry_price: row.entry_price,
    fees: row.fees,
    net_pnl: row.net_pnl,
    official_result: row.official_result,
    official_direction: row.official_direction,
    probability: row.probability,
    edge: row.edge,
    yes_ask: row.yes_ask,
    no_ask: row.no_ask,
    spot: row.spot,
    reference: row.reference,
    rules_sha256: row.rules_sha256,
    model_version: row.model_version,
    inputs: typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1 ? { pUp: p } : null,
  };
}

export type PublicIncident = Pick<Tables<"incidents">, "id" | "occurred_at" | "source" | "message">;
export type PublicAudit = Pick<Tables<"oracle_audit">, "id" | "ticker" | "received_at" | "result" | "rules_sha256" | "source_url">;

// Legacy incident messages can contain arbitrary internal/provider details.
export function projectIncident(row: Pick<Tables<"incidents">, "id" | "occurred_at">): PublicIncident {
  return { id: row.id, occurred_at: row.occurred_at, source: "Research desk", message: "Incident recorded; internal details withheld" };
}

export function projectAudit(row: PublicAudit): PublicAudit {
  let source_url = "";
  try {
    const url = new URL(row.source_url);
    if (url.protocol === "https:" && url.hostname === "api.elections.kalshi.com" && !url.username && !url.password && !url.port) {
      source_url = url.origin + url.pathname;
    }
  } catch { /* A malformed or untrusted URL is not public evidence. */ }
  return { id: row.id, ticker: row.ticker, received_at: row.received_at, result: row.result, rules_sha256: row.rules_sha256, source_url };
}
