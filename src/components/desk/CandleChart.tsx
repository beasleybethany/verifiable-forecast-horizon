import { SITE_COPY } from "@/lib/desk/site-copy";
import { useEffect, useMemo, useState } from "react";
import type { Candle } from "@/lib/desk/types";
import { ema } from "@/lib/desk/forecast";
import { fmtEt, fmtUsd } from "@/lib/desk/format";

const PAD = { l: 4, r: 98, t: 10, b: 22 };
export function targetLabelY(target: number, ticks: readonly number[], min: number, max: number): number {
  const center = Math.max(min, Math.min(max, target));
  const candidates = [center, min, max, ...ticks.flatMap(t=>[t-22,t+22])].filter(t=>t>=min&&t<=max);
  return candidates.filter(y=>ticks.every(t=>Math.abs(t-y)>=22)).sort((a,b)=>Math.abs(a-center)-Math.abs(b-center))[0] ?? center;
}

export function CandleChart({ candles, reference, decimals, note, status = "success", error = null, retrying = false, onRetry, compact = false, beginner = false, now, source = null }: {
  candles: Candle[];
  reference: number | null;
  decimals: number;
  note: string | null;
  status?: "pending" | "error" | "success";
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  compact?: boolean;
  beginner?: boolean;
  now?: number;
  source?: string | null;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    if (!el) return;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(Math.max(280, Math.round(e.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const H = W < 500 ? (compact ? 152 : 220) : 280;
  const data = useMemo(() => {
    const limit = W < 500 ? 30 : 45;
    const latest = candles.at(-1)?.t;
    const bars: Candle[] = [];
    const e9s: number[] = [];
    const e21s: number[] = [];
    let e9: number | null = null;
    let e21: number | null = null;
    let previous: number | null = null;
    for (const candle of candles) {
      if (previous !== null && candle.t - previous !== 60_000) {
        e9 = null;
        e21 = null;
      }
      previous = candle.t;
      e9 = ema(e9, candle.c, 60_000, 540_000);
      e21 = ema(e21, candle.c, 60_000, 1_260_000);
      if (latest !== undefined && latest - candle.t < limit * 60_000) {
        bars.push(candle);
        e9s.push(e9);
        e21s.push(e21);
      }
    }
    return { bars, e9s, e21s };
  }, [candles, W]);

  if (!data.bars.length) {
    const unavailable = status === "error" || error !== null;
    const message = note ?? error ?? (status === "pending"
      ? "Loading 1-minute candles…"
      : unavailable
        ? "1-minute candles unavailable. No chart data has been verified."
        : "No fresh verified 1-minute candles returned.");
    return (
      <section className="desk-card instrument-price-chart" aria-label="Price chart availability">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={compact ? "decision-chart-heading" : "desk-label"}>{beginner ? SITE_COPY.markets.chart : compact ? "Exchange price" : "Price & indicator chart · 1m"}</div>
          <span className="instrument-proxy">{beginner ? "Exchange price · not official settlement" : <>Exchange proxy<span className="sr-only">, not settlement</span></>}</span>
        </div>
        <div ref={setEl} className="instrument-chart-body mt-2 flex flex-col items-center justify-center gap-3 text-center text-xs text-muted-foreground">
          <p role={unavailable ? "alert" : "status"}>{message}</p>
          {unavailable && onRetry && <button type="button" disabled={retrying} onClick={onRetry} className="min-h-11 rounded-md border border-border px-3 hover:bg-secondary disabled:opacity-50">{retrying ? "Retrying…" : "Retry candles"}</button>}
        </div>
      </section>
    );
  }

  const { bars, e9s, e21s } = data;
  const last = bars.at(-1)!;
  const chartIsStale = typeof now === "number" && (now - last.t > 120_000 || now < last.t);
  const vals = bars.flatMap((b) => [b.h, b.l]).concat(reference != null ? [reference] : []);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || hi * 0.001 || 1;
  const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.05)) / (span * 1.1)) * (H - PAD.t - PAD.b);
  const firstTime = bars[0]!.t;
  const minutes = (bars[bars.length - 1]!.t - firstTime) / 60_000 + 1;
  const step = (W - PAD.l - PAD.r) / minutes;
  const x = (i: number) => PAD.l + ((bars[i]!.t - firstTime) / 60_000 + 0.5) * step;
  const path = (s: number[]) => s.map((v, i) => `${i && bars[i]!.t - bars[i - 1]!.t === 60_000 ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const ticks = [...new Set([hi, (hi + lo) / 2, lo])];
  const plotRight = W - PAD.r;
  const labelY = reference !== null ? targetLabelY(y(reference), ticks.map(y), PAD.t + 14, H - PAD.b - 14) : null;

  return (
    <section className="desk-card instrument-price-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={compact ? "decision-chart-heading" : "desk-label"}>{beginner ? SITE_COPY.markets.chart : compact ? "Exchange price" : "Price & indicator chart · 1m"}</div>
        <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span className="instrument-proxy">{beginner ? "Exchange price · not official settlement" : <>Exchange proxy<span className="sr-only">, not settlement</span></>}</span>
          <>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-wa" />{beginner ? "Fast average (EMA 9)" : "EMA 9"}</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-chart-2" />{beginner ? "Slow average (EMA 21)" : "EMA 21"}</span>
          </>
          {reference !== null && <span className="flex items-center gap-1"><span className="h-0 w-3 border-t border-dashed border-foreground" />Verified contract target</span>}
        </div>
      </div>
      {(compact || beginner) && <p className="decision-muted">{source ? `${source} candles` : "1-minute exchange candles"} · {chartIsStale || status === "error" || error ? "Historical; not current" : "Last candle"} {fmtEt(last.t)} Central. <span>Separate from live trade feeds.</span></p>}
      <div ref={setEl} className="instrument-chart-body mt-2 w-full">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block h-auto max-w-full" role="img" aria-label={compact ? `1-minute exchange price candles${reference === null ? "" : " with verified contract target"}` : "1-minute candlestick chart with EMA 9, EMA 21 and window reference"}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeDasharray="2 4" strokeWidth={1} />
            <text x={W - PAD.r + 6} y={y(t) + 3} className="desk-num fill-muted-foreground" fontSize={10}>{fmtUsd(t, decimals)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const up = b.c >= b.o;
          const cls = up ? "fill-up stroke-up" : "fill-dn stroke-dn";
          const top = y(Math.max(b.o, b.c));
          const h = Math.max(1, Math.abs(y(b.o) - y(b.c)));
          return (
            <g key={b.t} className={cls}>
              <title>{`${new Date(b.t).toISOString()} · Open ${fmtUsd(b.o, decimals)} · High ${fmtUsd(b.h, decimals)} · Low ${fmtUsd(b.l, decimals)} · Close ${fmtUsd(b.c, decimals)}`}</title>
              <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} strokeWidth={1} />
              <rect x={x(i) - step * 0.32} y={top} width={step * 0.64} height={h} />
            </g>
          );
        })}
        <><path d={path(e9s)} className="stroke-wa" fill="none" strokeWidth={1.5} />
        <path d={path(e21s)} className="stroke-chart-2" fill="none" strokeWidth={1.5} /></>
        {reference != null && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(reference)} y2={y(reference)} className="stroke-foreground" strokeDasharray="5 4" strokeWidth={1} />
            {labelY !== null && <g data-target-pill="true">
              <path d={`M${plotRight},${y(reference)} L${plotRight+3},${labelY} L${plotRight+5},${labelY}`} className="stroke-foreground" fill="none" strokeWidth={1} />
              <rect x={plotRight+5} y={labelY-13} width={PAD.r-9} height={26} rx={4} className="instrument-target-pill" />
              <text x={plotRight+10} y={labelY-2} fontSize={9} className="instrument-target-text desk-num">TARGET</text>
              <text x={plotRight+10} y={labelY+9} fontSize={10} className="instrument-target-text desk-num">{fmtUsd(reference, decimals)}</text>
            </g>}
          </g>
        )}
        {[...new Set([0, Math.floor(bars.length / 2), bars.length - 1])].map((i, k) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={k === 0 ? "start" : k === 2 ? "end" : "middle"} className="desk-num fill-muted-foreground" fontSize={10}>{fmtEt(bars[i]!.t)}</text>
        ))}
      </svg>
      </div>
    </section>
  );
}
