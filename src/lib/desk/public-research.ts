import { MARKS } from "./forecast";
import { PAPER_ENTRY_MINUTE } from "./paper-schedule";
import { recordedTarget, type CapturedTargetEvidence } from "./official-target";
import { recordedSpotFaults, type RecordedFeedFault } from "./feed-health";
import type { Tables } from "@/integrations/supabase/types";

export const RECORD_COLUMNS = "id,asset,ticker,kind,minute,window_start,window_end,scheduled_at,captured_at,settled_at,missed,direction,signal,side,entry_price,fees,net_pnl,official_result,official_direction,probability,edge,yes_ask,no_ask,spot,reference,rules_sha256,model_version,inputs,gate" as const;
type SelectedRecord = Pick<Tables<"records">, "id" | "asset" | "ticker" | "kind" | "minute" | "window_start" | "window_end" | "scheduled_at" | "captured_at" | "settled_at" | "missed" | "direction" | "signal" | "side" | "entry_price" | "fees" | "net_pnl" | "official_result" | "official_direction" | "probability" | "edge" | "yes_ask" | "no_ask" | "spot" | "reference" | "rules_sha256" | "model_version" | "inputs" | "gate">;
const SKIP_LABELS = {
  feed: "Fresh market or exchange data was missing.",
  validation: "Model validation or its checks were unavailable.",
  edge: "The estimated advantage did not meet the minimum.",
  window: "Outside the decision window.",
  quotes: "A usable quote or verified fee was missing.",
  anomaly: "A data integrity check blocked this entry.",
  drift: "The model’s recent behavior triggered a safeguard.",
  accuracy: "Recent accuracy triggered a safeguard.",
  features: "Not enough verified data for the estimate.",
  closed: "The market had already closed.",
} as const;
export type PublicRecord = Omit<SelectedRecord, "gate"> & { skip_reason?: string; feed_faults?: RecordedFeedFault[]; target_reference?: CapturedTargetEvidence };
export function paperSkipReason(gate: string | null): string | undefined {
  return gate && Object.hasOwn(SKIP_LABELS, gate) ? SKIP_LABELS[gate as keyof typeof SKIP_LABELS] : undefined;
}

/** Only group approved public labels, never an internal or historical raw reason. */
export function publicPaperSkipLabel(reason: string | undefined): string {
  return Object.values<string>(SKIP_LABELS).some(label => label === reason) && reason
    ? reason : "No specific reason recorded.";
}

// Keep the displayed/exported fields, but never send provider input payloads,
// internal model features, or arbitrary extra fields to the browser.
export function projectRecord(row: Omit<SelectedRecord, "gate"> & { gate?: string | null }): PublicRecord {
  const p = row.inputs && typeof row.inputs === "object" && !Array.isArray(row.inputs) ? row.inputs["pUp"] : null;
  const skipReason = paperSkipReason(row.gate ?? null);
  const target = recordedTarget(row.inputs, row.ticker.split("-")[0]!, row.reference);
  const faults = row.gate === "feed" && !row.missed && row.inputs && typeof row.inputs === "object" && !Array.isArray(row.inputs)
    ? recordedSpotFaults(row.inputs["sources"], Date.parse(row.captured_at), row.inputs["responseFailures"]) : [];
  return {
    id: row.id,
    ...(target ? { target_reference: target } : {}),
    ...(skipReason ? { skip_reason: skipReason } : {}),
    ...(faults.length ? { feed_faults: faults } : {}),
    asset: row.asset,
    ticker: row.ticker,
    kind: row.kind,
    minute: row.minute,
    window_start: row.window_start,
    window_end: row.window_end,
    scheduled_at: row.scheduled_at,
    captured_at: row.captured_at,
    settled_at: row.settled_at,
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

export function recordPUp(row: PublicRecord): number | null {
  const inputs = row.inputs as { pUp?: number } | null;
  return typeof inputs?.pUp === "number" ? inputs.pUp : null;
}

export function captureDelayMs(row: PublicRecord): number | null {
  // The worker also writes captured_at when recording unavailable spot evidence.
  if (row.missed || row.spot == null || !Number.isFinite(row.spot) || row.spot <= 0) return null;
  const delay = Date.parse(row.captured_at) - Date.parse(row.scheduled_at);
  return Number.isFinite(delay) && delay >= 0 ? delay : null;
}

export function hasRecordedPosition(row: Pick<PublicRecord, "missed" | "side" | "signal" | "entry_price" | "fees">) {
  return !row.missed &&
    (row.side === "YES" || row.side === "NO") && row.signal === `ENTER ${row.side}` &&
    row.entry_price != null && Number.isFinite(row.entry_price) &&
    row.fees != null && Number.isFinite(row.fees);
}

export function checkpointCorrect(row: PublicRecord): boolean | null {
  if ((row.kind !== "prediction" || !MARKS.includes(row.minute as (typeof MARKS)[number])) || row.missed ||
      (row.official_result !== "YES" && row.official_result !== "NO") ||
      (row.direction !== "UP" && row.direction !== "DOWN") ||
      (row.official_direction !== "UP" && row.official_direction !== "DOWN")) return null;
  return row.direction === row.official_direction;
}

// Minute-11 paper observations are graded separately, never pooled into
// canonical checkpoint accuracy or used to imply a profitable/qualified entry.
export function paperObservationCorrect(row: PublicRecord): boolean | null {
  if (row.kind !== "paper" || row.minute !== PAPER_ENTRY_MINUTE || row.missed ||
      (row.official_result !== "YES" && row.official_result !== "NO") ||
      (row.direction !== "UP" && row.direction !== "DOWN") ||
      (row.official_direction !== "UP" && row.official_direction !== "DOWN")) return null;
  return row.direction === row.official_direction;
}

export function recordedPaperPnl(row: Parameters<typeof hasRecordedPosition>[0] & Pick<PublicRecord, "official_result" | "net_pnl">): number | null {
  if (!hasRecordedPosition(row) || (row.official_result !== "YES" && row.official_result !== "NO") ||
      row.net_pnl == null || !Number.isFinite(row.net_pnl)) return null;
  return row.net_pnl;
}

export function trackRecordCsv(rows: PublicRecord[]): string {
  const head = [
    "window_end", "ticker", "minute", "asset", "missed", "called", "signal", "p_up", "p_yes",
    "edge", "yes_ask", "no_ask", "spot", "reference", "official_result", "right", "paper_cents",
    "rules_sha256", "model_version", "record_kind", "paper_observation_right", "captured_at", "scheduled_at", "capture_delay_ms", "settled_at", "reference_exact", "reference_precision", "reference_source",
  ];
  const lines = rows.map((row) => {
    const correct = checkpointCorrect(row);
    const right = correct == null ? "" : correct ? "yes" : "no";
    const paperCorrect = paperObservationCorrect(row);
    const paperRight = paperCorrect == null ? "" : paperCorrect ? "yes" : "no";
    const pnl = recordedPaperPnl(row);
    const paperCents = pnl == null ? "" : (pnl * 100).toFixed(1);
    return [
      row.window_end, row.ticker, row.minute, row.asset, row.missed, row.direction ?? "", row.signal,
      recordPUp(row) ?? "", row.probability ?? "", row.edge ?? "", row.yes_ask ?? "", row.no_ask ?? "",
      row.spot ?? "", row.reference ?? "", row.official_result, right, paperCents,
      row.rules_sha256 ?? "", row.model_version, row.kind, paperRight, row.captured_at,
      row.scheduled_at, captureDelayMs(row) ?? "", row.settled_at ?? "",
      row.target_reference?.exact ?? "", row.target_reference?.decimals ?? "", row.target_reference?.source ?? "",
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(",");
  });
  return [head.join(","), ...lines].join("\n");
}

export type PublicIncident = Pick<Tables<"incidents">, "id" | "occurred_at" | "source" | "message">;
export type PublicAudit = Pick<Tables<"oracle_audit">, "id" | "ticker" | "received_at" | "result" | "rules_sha256" | "source_url"> & { close_at?: string };

export function auditCloseAt(row: PublicAudit, response: unknown): string | undefined {
  if (!response || typeof response !== "object" || Array.isArray(response)) return;
  const data = response as Record<string, unknown>;
  const timestamp = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
  const start = timestamp(data["open_time"]);
  const end = timestamp(data["close_time"]);
  const received = Date.parse(row.received_at);
  if (data["ticker"] !== row.ticker || data["market_type"] !== "binary" || data["status"] !== "finalized" ||
      !["YES", "NO"].includes(row.result ?? "") || data["result"] !== row.result?.toLowerCase() ||
      ![start,end,received].every(Number.isFinite) || end-start !== 900_000 || received < end) return;
  return new Date(end).toISOString();
}
export function auditReceiptDelayMs(row: PublicAudit): number | null {
  const delay = Date.parse(row.received_at) - Date.parse(row.close_at ?? "");
  return Number.isFinite(delay) && delay >= 0 ? delay : null;
}

// Legacy incident messages can contain arbitrary internal/provider details.
export function projectIncident(row: Pick<Tables<"incidents">, "id" | "occurred_at">): PublicIncident {
  return { id: row.id, occurred_at: row.occurred_at, source: "Research desk", message: "Incident recorded; internal details withheld" };
}

export function projectAudit(row: PublicAudit & { response?: unknown }): PublicAudit {
  let source_url = "";
  try {
    const url = new URL(row.source_url);
    if (url.protocol === "https:" && ["api.elections.kalshi.com", "external-api.kalshi.com", "external-api-read.kalshi.com"].includes(url.hostname) && !url.username && !url.password && !url.port) {
      source_url = url.origin + url.pathname;
    }
  } catch { /* A malformed or untrusted URL is not public evidence. */ }
  const close_at = auditCloseAt(row, row.response);
  return { id: row.id, ticker: row.ticker, received_at: row.received_at, result: row.result, rules_sha256: row.rules_sha256, source_url, ...(close_at ? { close_at } : {}) };
}
