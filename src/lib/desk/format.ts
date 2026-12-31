import { DEFAULT_CONFIG } from "./forecast";
import { exactTargetLabel, type CapturedTargetEvidence } from "./official-target";

export const fmtUsd = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? "—" : `$${v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const fmtTarget = (v: number | null | undefined, d: number, evidence?: CapturedTargetEvidence) =>
  evidence ? (Number(evidence.exact) === v ? exactTargetLabel(evidence) ?? "—" : "—") : fmtUsd(v,d);
export const fmtPct = (v: number | null | undefined, d = 1, sign = false) =>
  v == null || !Number.isFinite(v) ? "—" : `${sign && v >= 0 ? "+" : ""}${v.toFixed(d)}%`;
export const fmtCents = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(v * 100 < 10 || v * 100 > 90 ? 1 : 0)}¢`;
export const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

// Kept as fmtEt for existing imports; the desk's display timezone is Biloxi, Mississippi (Central Time).
// This formats presentation only. All market timestamps and countdown arithmetic remain UTC/epoch based.
export const fmtEt = (ms: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(ms);

export type Phase = "Warmup 0–3m" | "Active" | "Target Window 3:00–5:30 left" | "Settlement Lock <60s" | "Closed";
export function windowPhase(start: number, end: number, now: number): Phase {
  const left = (end - now) / 1000;
  const elapsed = (now - start) / 1000;
  if (left <= 0) return "Closed";
  if (left < 60) return "Settlement Lock <60s";
  if (left >= DEFAULT_CONFIG.targetMinSec && left <= DEFAULT_CONFIG.targetMaxSec) return "Target Window 3:00–5:30 left";
  if (elapsed < 180) return "Warmup 0–3m";
  return "Active";
}

// UI only; timestamps for capture and grading stay in UTC.
const centralWithDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", month: "short", day: "numeric",
  hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
});
export function fmtCentralTimestamp(ms: number): string {
  return Number.isFinite(new Date(ms).getTime()) ? centralWithDate.format(ms) : "Unavailable";
}
