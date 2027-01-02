import { useMemo, useState } from "react";
import { pairedCheckpointChart, type ChartWindow } from "@/lib/desk/paired-checkpoint-chart";
import { fmtCentralTimestamp, fmtUsd } from "@/lib/desk/format";
import type { PublicRecord } from "@/lib/desk/public-research";

const pct = (value: number | null) => (value === null ? "—" : `${(100 * value).toFixed(1)}%`);

export function PairedCheckpointChart({
  rows,
  asset,
  window,
  now,
}: {
  rows: readonly PublicRecord[];
  asset: string;
  window: ChartWindow;
  now: number;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(12);
  // Closed-window eligibility does not change as the page clock advances after the close.
  const settledCutoff = Math.min(now, window.end);
  const chart = useMemo(
    () => (open ? pairedCheckpointChart(rows, asset, window, settledCutoff) : null),
    [open, rows, asset, window, settledCutoff],
  );
  const active = chart?.marks.find((mark) => mark.minute === selected);
  const prices = chart?.marks.flatMap((mark) => (mark.spot === null ? [] : [mark.spot])) ?? [];
  if (chart?.target != null) prices.push(chart.target);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 1;
  const left = 43,
    right = 318;
  const x = (stamp: number) => left + ((stamp - window.start) / 900_000) * (right - left);
  const py = (price: number) => (max === min ? 43 : 70 - ((price - min) / (max - min)) * 49);
  const qy = (p: number) => 190 - p * 75;
  const decimals = asset === "DOGE" || asset === "XRP" ? 4 : 2;
  const usd = (price: number | null) => (price === null ? "—" : fmtUsd(price, decimals));

  return (
    <details
      className="rounded-lg border border-border px-3"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
        Price and probability at each checkpoint
      </summary>
      {chart && (
        <div className="grid max-w-xl gap-2 pb-3">
          <p className="text-xs text-muted-foreground">
            Closed-window replay. Exchange price is a proxy, not settlement. Dots use capture time;
            gaps stay blank.
          </p>
          {chart.conflictingRules && (
            <p className="text-xs" role="status">
              Recorded rules conflict. The target and comparisons are withheld.
            </p>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose checkpoint to inspect">
            {chart.marks.map((mark) => (
              <button
                key={mark.minute}
                type="button"
                aria-pressed={selected === mark.minute}
                className="min-h-11 rounded border border-border px-3 text-xs aria-pressed:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => setSelected(mark.minute)}
              >
                {mark.minute} min
              </button>
            ))}
          </div>
          {active && (
            <div className="rounded-md bg-secondary px-3 py-2 text-xs" role="status">
              <strong>
                {active.minute} min · {active.state}
              </strong>
              {active.stamp !== null && <p>{fmtCentralTimestamp(active.stamp)}</p>}
              <p>
                Exchange {usd(active.spot)} · Target {usd(chart.target)}
              </p>
              <p>
                Horizon YES {pct(active.probability)} · Kalshi YES midpoint {pct(active.midpoint)}
              </p>
              <p>
                Saved bid–ask before fees:{" "}
                {active.bid === null || active.ask === null
                  ? "Unavailable"
                  : `${(active.bid * 100).toFixed(1)}¢–${(active.ask * 100).toFixed(1)}¢`}
              </p>
            </div>
          )}
          <svg
            viewBox="0 0 330 216"
            role="img"
            aria-label="Exchange price above and YES probability below, on the same 15-minute axis. Checkpoint buttons provide exact values."
          >
            <text x={left} y="12" fontSize="10" className="fill-foreground">
              EXCHANGE PRICE
            </text>
            <text x={left} y="104" fontSize="10" className="fill-foreground">
              YES PROBABILITY
            </text>
            {chart.target !== null && (
              <line
                x1={left}
                x2={right}
                y1={py(chart.target)}
                y2={py(chart.target)}
                strokeDasharray="4 3"
                className="stroke-foreground"
              />
            )}
            {[0, 0.5, 1].map((p) => (
              <g key={p}>
                <line x1={left} x2={right} y1={qy(p)} y2={qy(p)} className="stroke-border" />
                <text x="5" y={qy(p) + 3} fontSize="9" className="fill-muted-foreground">
                  {p * 100}%
                </text>
              </g>
            ))}
            {active?.stamp != null && (
              <line
                x1={x(active.stamp)}
                x2={x(active.stamp)}
                y1="18"
                y2="192"
                className="stroke-primary"
                strokeDasharray="2 3"
              />
            )}
            {chart.marks.map((mark) =>
              mark.stamp === null ? null : (
                <g key={mark.minute}>
                  {mark.spot !== null && (
                    <circle
                      cx={x(mark.stamp)}
                      cy={py(mark.spot)}
                      r="3.5"
                      className="fill-primary"
                    />
                  )}
                  {mark.bid !== null && mark.ask !== null && (
                    <line
                      x1={x(mark.stamp)}
                      x2={x(mark.stamp)}
                      y1={qy(mark.bid)}
                      y2={qy(mark.ask)}
                      strokeWidth="5"
                      className="stroke-muted-foreground/60"
                    />
                  )}
                  {mark.midpoint !== null && (
                    <rect
                      x={x(mark.stamp) - 2.5}
                      y={qy(mark.midpoint) - 2.5}
                      width="5"
                      height="5"
                      className="fill-muted-foreground"
                    />
                  )}
                  {mark.probability !== null && (
                    <circle
                      cx={x(mark.stamp)}
                      cy={qy(mark.probability)}
                      r="4.5"
                      fill="none"
                      strokeWidth="2"
                      className="stroke-primary"
                    />
                  )}
                </g>
              ),
            )}
            {[0, 3, 6, 9, 12, 15].map((m) => (
              <text
                key={m}
                x={x(window.start + m * 60000)}
                y="208"
                textAnchor="middle"
                fontSize="9"
                className="fill-muted-foreground"
              >
                {m}m
              </text>
            ))}
          </svg>
          <p className="text-xs text-muted-foreground">
            Circle: Horizon estimate. Square: Kalshi midpoint. Vertical quote marks: bid–ask before
            fees, not an executable fill or a fee band.
          </p>
        </div>
      )}
    </details>
  );
}
