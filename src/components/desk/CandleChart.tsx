import { useEffect, useMemo, useState } from "react";
import type { Candle } from "@/lib/desk/types";
import { ema } from "@/lib/desk/forecast";
import { fmtEt, fmtUsd } from "@/lib/desk/format";

const PAD = { l: 4, r: 78, t: 10, b: 22 };

export function CandleChart({ candles, reference, live, decimals, note }: { candles: Candle[]; reference: number | null; live: number | null; decimals: number; note: string | null }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(Math.max(280, Math.round(e.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const H = W < 500 ? 220 : 280;
  const data = useMemo(() => {
    const bars = candles.slice(W < 500 ? -30 : -45);
    if (live != null && bars.length) {
      const last = bars[bars.length - 1]!;
      bars[bars.length - 1] = { ...last, c: live, h: Math.max(last.h, live), l: Math.min(last.l, live) };
    }
    let e9: number | null = null;
    let e21: number | null = null;
    const e9s: number[] = [];
    const e21s: number[] = [];
    for (const c of candles.slice(0, candles.length - bars.length)) { e9 = ema(e9, c.c, 60000, 540000); e21 = ema(e21, c.c, 60000, 1260000); }
    for (const c of bars) { e9 = ema(e9, c.c, 60000, 540000); e21 = ema(e21, c.c, 60000, 1260000); e9s.push(e9); e21s.push(e21); }
    return { bars, e9s, e21s };
  }, [candles, live, W]);

  if (!data.bars.length) {
    return (
      <section className="desk-card">
        <div className="desk-label">Price &amp; indicator chart</div>
        <div ref={setEl} className="flex h-40 items-center justify-center text-xs text-muted-foreground">{note ?? "Loading 1-minute candles…"}</div>
      </section>
    );
  }

  const { bars, e9s, e21s } = data;
  const vals = bars.flatMap((b) => [b.h, b.l]).concat(reference != null ? [reference] : []);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || hi * 0.001 || 1;
  const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.05)) / (span * 1.1)) * (H - PAD.t - PAD.b);
  const step = (W - PAD.l - PAD.r) / bars.length;
  const x = (i: number) => PAD.l + i * step + step / 2;
  const path = (s: number[]) => s.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const ticks = [hi, (hi + lo) / 2, lo];

  return (
    <section className="desk-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="desk-label">Price &amp; indicator chart · 1m</div>
        <div className="flex gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-wa" />EMA 9</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-chart-2" />EMA 21</span>
          <span className="flex items-center gap-1"><span className="h-0 w-3 border-t border-dashed border-foreground" />Window reference</span>
        </div>
      </div>
      <div ref={setEl} className="mt-2 w-full">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-label="1-minute candlestick chart with EMA 9, EMA 21 and window reference">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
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
              <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} strokeWidth={1} />
              <rect x={x(i) - step * 0.32} y={top} width={step * 0.64} height={h} />
            </g>
          );
        })}
        <path d={path(e9s)} className="stroke-wa" fill="none" strokeWidth={1.5} />
        <path d={path(e21s)} className="stroke-chart-2" fill="none" strokeWidth={1.5} />
        {reference != null && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(reference)} y2={y(reference)} className="stroke-foreground" strokeDasharray="5 4" strokeWidth={1} />
            <text x={PAD.l + 4} y={y(reference) - 4} className="desk-num fill-foreground" fontSize={10}>REF {fmtUsd(reference, decimals)}</text>
          </g>
        )}
        {[0, Math.floor(bars.length / 2), bars.length - 1].map((i, k) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={k === 0 ? "start" : k === 2 ? "end" : "middle"} className="desk-num fill-muted-foreground" fontSize={10}>{fmtEt(bars[i]!.t)}</text>
        ))}
      </svg>
      </div>
    </section>
  );
}
