import { useMemo, useState } from "react";
import { coverageKey, makeBenchmarkCurve, makeCoverageGrid } from "@/lib/desk/benchmark-visuals";
import type { BenchmarkExportRow } from "@/lib/desk/benchmark-readout";
import { fmtCentralTimestamp, fmtEt, fmtUsd } from "@/lib/desk/format";

const signed = (units: number) =>
  `${units < 0 ? "−" : units > 0 ? "+" : ""}${fmtUsd(Math.abs(units) / 10_000, 4)}`;

export function BenchmarkVisuals({
  rows,
  asset,
}: {
  rows: readonly BenchmarkExportRow[];
  asset: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [block, setBlock] = useState(2);
  const grid = useMemo(() => (open ? makeCoverageGrid(rows, asset) : null), [open, rows, asset]);
  const curve = useMemo(() => (open ? makeBenchmarkCurve(rows) : null), [open, rows]);
  const ends = grid?.ends.slice(block * 8, block * 8 + 8) ?? [];
  return (
    <details
      className="desk-card benchmark-visuals"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">
        Coverage and fee charts
      </summary>
      {curve && (
        <div className="grid gap-5 pb-2">
          <section aria-label="Paper benchmark coverage" className="grid gap-2">
            <h4 className="font-semibold">Coverage by 15-minute window</h4>
            <p className="text-xs text-muted-foreground">
              Latest 24 slots in the loaded benchmark history. A blank cell is not evidence of an
              outage.
            </p>
            {grid ? (
              <>
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  Windows
                  <select
                    className="min-h-11 rounded border border-border bg-background px-2"
                    value={block}
                    onChange={(event) => setBlock(Number(event.target.value))}
                  >
                    {[2, 1, 0].map((n) => (
                      <option key={n} value={n}>
                        {n === 2 ? "Latest 8" : n === 1 ? "Previous 8" : "Oldest 8"}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">
                  {fmtCentralTimestamp(ends[0]!)} through {fmtCentralTimestamp(ends.at(-1)!)}
                </p>
                <table className="benchmark-matrix">
                  <caption className="sr-only">
                    Benchmark status by asset and Central Time contract close
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Asset</th>
                      {ends.map((end) => (
                        <th scope="col" key={end}>
                          <abbr title={fmtCentralTimestamp(end)}>{fmtEt(end).split(" ")[0]}</abbr>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {grid.assets.map((row) => (
                      <tr key={row.asset}>
                        <th scope="row">{row.asset}</th>
                        {row.states.slice(block * 8, block * 8 + 8).map((state, i) => (
                          <td key={ends[i]} data-coverage={state} title={coverageKey[state].label}>
                            <span aria-hidden="true">{coverageKey[state].icon}</span>
                            <span className="sr-only">{coverageKey[state].label}</span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Coverage legend">
                  {Object.entries(coverageKey).map(([state, value]) => (
                    <li key={state}>
                      <b className="desk-num">{value.icon}</b> {value.label}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No eligible recorded windows in this view.</p>
            )}
          </section>
          <section aria-label="Simulated result before and after fees" className="grid gap-2">
            <h4 className="font-semibold">How fees changed the result</h4>
            {curve.status === "ok" ? (
              <FeeCurve curve={curve} />
            ) : (
              <p className="text-sm" role="status">
                {curve.status === "unreconciled"
                  ? "Chart withheld: some settled rows did not reconcile."
                  : "At least two settled windows are needed for a comparison."}
              </p>
            )}
          </section>
        </div>
      )}
    </details>
  );
}

function FeeCurve({
  curve,
}: {
  curve: Extract<ReturnType<typeof makeBenchmarkCurve>, { status: "ok" }>;
}) {
  const points = curve.points;
  const values = points.flatMap((point) => [point.beforeFee, point.afterFee]);
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const first = points[0]!,
    last = points.at(-1)!;
  const width = 352,
    left = 69,
    bottom = 130,
    top = 15;
  const x = (t: number) => left + ((width - left - 9) * (t - first.end)) / (last.end - first.end);
  const y = (v: number) =>
    max === min ? (top + bottom) / 2 : top + ((bottom - top) * (max - v)) / (max - min);
  const coords = (key: "beforeFee" | "afterFee", series = points) =>
    series.map((p) => `${x(p.end)},${y(p[key])}`).join(" ");
  return (
    <figure className="grid max-w-xl gap-2">
      <svg
        viewBox={`0 0 ${width} 145`}
        role="img"
        aria-label="Cumulative simulated P&L before and after estimated fees. Ending values and date range are below."
      >
        {[...new Set([max, 0, min])].map((v) => (
          <g key={v}>
            <line x1={left} x2={width - 9} y1={y(v)} y2={y(v)} className="stroke-border" />
            <text
              x={left - 5}
              y={y(v) + 3}
              textAnchor="end"
              fontSize="9"
              className="fill-muted-foreground"
            >
              {signed(v)}
            </text>
          </g>
        ))}
        <polygon
          points={coords("beforeFee") + " " + coords("afterFee", [...points].reverse())}
          className="fill-primary/15"
        />
        <polyline
          points={coords("beforeFee")}
          fill="none"
          strokeDasharray="4 4"
          strokeWidth="2"
          className="stroke-muted-foreground"
        />
        <polyline
          points={coords("afterFee")}
          fill="none"
          strokeWidth="2"
          className="stroke-primary"
        />
      </svg>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt>Before fees · dashed</dt>
          <dd className="desk-num">{signed(last.beforeFee)}</dd>
        </div>
        <div>
          <dt>After fees · solid</dt>
          <dd className="desk-num">{signed(last.afterFee)}</dd>
        </div>
        <div>
          <dt>Estimated fees</dt>
          <dd className="desk-num">{fmtUsd(curve.fees / 10_000, 4)}</dd>
        </div>
      </dl>
      <figcaption className="text-xs text-muted-foreground">
        {curve.count} settled simulations across {points.length} windows, grouped by contract close.
        Before fees still includes the saved entry price. {fmtCentralTimestamp(first.end)} to{" "}
        {fmtCentralTimestamp(last.end)}. Partial history, not an account balance.
      </figcaption>
    </figure>
  );
}
