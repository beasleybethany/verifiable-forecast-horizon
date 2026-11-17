// Daily and weekly research reviews built from database aggregates. Skipped for periods without processing + settlements.
import { asJson, iso, type Admin } from "./server/admin";

type Stats = {
  issued: number; missed: number; pending: number; settled: number; windows_settled: number; signals: number; signals_won: number; paper_pnl: number; blocked: number;
  by_asset: { asset: string; n: number; right_n: number; brier_model: number | null; brier_baseline: number | null; pnl: number; trades: number }[];
  by_class: Record<string, number>;
  by_model: { model_version: string; n: number; right_n: number; brier: number | null; pnl: number }[];
  by_regime: { regime_vol: string; regime_liq: string; n: number; right_n: number; brier: number | null }[];
  worker_runs: Record<string, number>;
  errors_opened: number;
  high_errors: { category: string; asset: string | null; message: string; status: string }[];
  drift_alerts: { asset: string; kind: string; message: string; active: boolean }[];
  model_events: { at: string; asset: string; event: string; reason: string }[];
};

const dayStart = (ms: number) => { const d = new Date(ms); d.setUTCHours(0, 0, 0, 0); return d.getTime(); };
const weekStart = (ms: number) => { const d = dayStart(ms); const wd = (new Date(d).getUTCDay() + 6) % 7; return d - wd * 86400_000; };

function summarize(period: "daily" | "weekly", s: Stats, coverage: number) {
  const acc = s.settled ? s.by_asset.reduce((a, b) => a + b.right_n, 0) / s.settled : null;
  const parts = [
    `${s.issued} forecasts issued (${s.missed} missed), ${s.settled} settled across ${s.windows_settled} windows`,
    acc == null ? "no settled calls yet" : `directional accuracy ${(acc * 100).toFixed(1)}%`,
    `${s.signals} signals (${s.signals_won} won), paper PnL ${(s.paper_pnl * 100).toFixed(1)}¢`,
    `${s.blocked} blocked opportunities graded`,
    `worker coverage ${(coverage * 100).toFixed(0)}%`,
  ];
  if (s.high_errors.length) parts.push(`${s.high_errors.length} high-severity issue(s)`);
  if (s.drift_alerts.length) parts.push(`${s.drift_alerts.length} drift alert(s)`);
  if (period === "weekly") parts.push(`${s.model_events.filter((e) => e.event === "promoted").length} promotion(s), ${s.model_events.filter((e) => e.event === "rejected").length} rejection(s)`);
  return parts.join(" · ") + ".";
}

async function build(admin: Admin, period: "daily" | "weekly", start: number, end: number, now: number) {
  const { data: existing } = await admin.from("research_reviews").select("status").eq("period", period).eq("period_start", iso(start)).maybeSingle();
  if (existing?.status === "final") return "kept";
  const { data, error } = await admin.rpc("review_stats", { p_start: iso(start), p_end: iso(end) });
  if (error) throw new Error(`review_stats: ${error.message}`);
  const s = data as unknown as Stats;
  const runs = s.worker_runs["checkpoint"] ?? 0;
  if (!runs || !s.windows_settled) return "skipped: no background processing or settlements";
  const minutes = (Math.min(end, now) - start) / 60_000;
  const coverage = Math.min(1, runs / Math.max(1, minutes));
  const status = end <= now - 30 * 60_000 ? "final" : "partial";
  const sampleWarning = s.settled < 100 ? `Only ${s.settled} settled checkpoints in this period: treat per-asset and per-regime numbers as noisy.` : null;
  const { error: e } = await admin.from("research_reviews").upsert({
    period, period_start: iso(start), period_end: iso(end), status, generated_at: iso(now),
    summary: summarize(period, s, coverage), content: asJson({ ...s, coverage, sampleWarning }),
  }, { onConflict: "period,period_start" });
  if (e) throw new Error(`review upsert: ${e.message}`);
  return status;
}

export async function runReviews(admin: Admin, now: number) {
  const d0 = dayStart(now);
  const w0 = weekStart(now);
  return {
    today: await build(admin, "daily", d0, d0 + 86400_000, now),
    yesterday: await build(admin, "daily", d0 - 86400_000, d0, now),
    week: await build(admin, "weekly", w0, w0 + 7 * 86400_000, now),
    lastWeek: await build(admin, "weekly", w0 - 7 * 86400_000, w0, now),
  };
}
