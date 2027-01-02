import { DESCRIPTIVE_SAMPLE_WARNING_N } from "@/lib/desk/record-gap-coverage";
import {useMemo,useState} from "react";
import { liveCalibration, matchedBrierSkill, CALIBRATION_MARKS, type CalibrationMark, type CalibrationRecord } from "@/lib/desk/live-calibration";

export function FairMarketComparison({paired,baseline}:{paired:ReturnType<typeof liveCalibration>["paired"];baseline:boolean}) {
  const skill = matchedBrierSkill(paired.n, paired.forecastBrier, paired.marketBrier);
  return <div className="rounded-md border border-border p-3 text-sm" role="group" aria-label="Same-checkpoint market comparison">
    <h4 className="font-semibold">Does the forecast beat Kalshi’s prices?</h4>
    <p className="mt-1 text-muted-foreground">{paired.n} matched {paired.n===1?"window":"windows"} · {paired.missing} without usable quotes.</p>
    {paired.n < DESCRIPTIVE_SAMPLE_WARNING_N && <p className="text-xs text-wa">SAMPLE_TOO_SMALL · N={paired.n}; fewer than 200 matched windows. Descriptive only.</p>}
    {!paired.n ? <p className="mt-1">No matched forecasts and quotes yet.</p> :
      paired.n<30 ? <p className="mt-1">Not enough matches to compare yet.</p> :
      <dl className="mt-2 grid grid-cols-2 gap-2 desk-num">
        <div><dt>{baseline ? "Simple baseline" : "Recorded forecast"}</dt><dd>{paired.forecastBrier?.toFixed(4)??"—"}</dd></div>
        <div><dt>Kalshi price midpoint</dt><dd>{paired.marketBrier?.toFixed(4)??"—"}</dd></div>
        <div><dt>Brier skill vs. Kalshi</dt><dd>{skill === null ? "Unavailable" : `${(skill*100).toFixed(1)}%`}</dd></div>
      </dl>}
    <p className="mt-2 text-xs text-muted-foreground">Both probabilities use the same recorded contract, checkpoint and official outcome. Lower Brier score means better probability estimates in this sample. Positive Brier skill means lower probability error than the matched market; negative means higher error. The midpoint is a comparison price, not a fill or a measure of profit.</p>
  </div>;
}

function CalibrationPlot({ bins }: { bins: ReturnType<typeof liveCalibration>["bins"] }) {
  const x = (p: number) => 42 + p * 250;
  const y = (p: number) => 173 - p * 142;
  return <figure className="instrument-calibration">
    <svg viewBox="0 0 320 205" role="img" aria-label="Reliability plot. Horizontal: mean predicted YES. Vertical: official YES rate by bin. Exact values follow in the table.">
      {[0, 0.5, 1].map(p => <g key={p}>
        <line x1={x(0)} x2={x(1)} y1={y(p)} y2={y(p)} className="stroke-border"/>
        <text x="5" y={y(p) + 4} fontSize="10" className="fill-muted-foreground">{p * 100}%</text>
        <text x={x(p)} y="190" textAnchor="middle" fontSize="10" className="fill-muted-foreground">{p * 100}%</text>
      </g>)}
      <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} strokeDasharray="4 3" className="stroke-muted-foreground"/>
      {bins.map(bin => {
        const z = 1.96;
        const variance = z * z / bin.n;
        const center = (bin.actual + variance / 2) / (1 + variance);
        const radius = z * Math.sqrt(bin.actual * (1 - bin.actual) / bin.n + variance / (4 * bin.n)) / (1 + variance);
        const lo = y(Math.max(0, center - radius));
        const hi = y(Math.min(1, center + radius));
        const at = x(bin.predicted);
        return <g key={bin.label}>
          <title>{`${bin.label} · ${bin.n} windows · observed ${(100 * bin.actual).toFixed(1)}%`}</title>
          <line x1={at} x2={at} y1={lo} y2={hi} className="stroke-primary" strokeWidth="2"/>
          <line x1={at-4} x2={at+4} y1={lo} y2={lo} className="stroke-primary"/>
          <line x1={at-4} x2={at+4} y1={hi} y2={hi} className="stroke-primary"/>
          <circle cx={at} cy={y(bin.actual)} r="3.5" className="fill-primary"/>
        </g>;
      })}
    </svg>
    <figcaption className="text-xs text-muted-foreground">Dashed line: ideal calibration. Bars: nominal 95% Wilson intervals within each bin; they do not account for dependence across windows.</figcaption>
  </figure>;
}

export function LiveCalibrationPanel({rows,asset}:{rows:readonly CalibrationRecord[];asset:string}) {
  const statsByMark=useMemo(()=>({3:liveCalibration(rows,asset,3),6:liveCalibration(rows,asset,6),9:liveCalibration(rows,asset,9),12:liveCalibration(rows,asset,12)}),[rows,asset]);
  return <CalibrationReadout asset={asset} statsByMark={statsByMark}/>;
}

export type CalibrationByMark = Record<CalibrationMark,ReturnType<typeof liveCalibration>>;
export function CalibrationReadout({statsByMark,asset}:{statsByMark:CalibrationByMark;asset:string}) {
  const [minute,setMinute] = useState<CalibrationMark>(3);
  const stats=statsByMark[minute];
  const pct=(n:number|null)=>n===null?"—":(n*100).toFixed(1)+"%";
  return <section className="desk-card space-y-3" aria-label="Probability calibration against official outcomes">
    <h3 className="desk-label">{asset} · probability calibration</h3>
    <label className="block text-sm font-medium">Time checked
      <select className="mt-1 block min-h-11 w-full rounded-md border border-border bg-background px-2 text-sm" value={minute} onChange={e=>{
        const mark=CALIBRATION_MARKS.find(m=>String(m)===e.target.value);
        if(mark!==undefined)setMinute(mark);
      }}>
        {CALIBRATION_MARKS.map(mark=><option key={mark} value={mark}>Minute {mark} ({15-mark} min left)</option>)}
      </select>
    </label>
    <p className="text-xs text-muted-foreground">One on-time minute-{minute} forecast per settled window; up to 500 recent windows with the latest recorded model version. Includes non-entry forecasts. Separate checkpoint samples cannot be combined into independent rounds. Not a guarantee of future accuracy.</p>
    <p className="text-sm">Model {stats.version??"—"} · {stats.n} eligible windows {stats.n<30?"· insufficient sample":""}</p>
    {stats.n < DESCRIPTIVE_SAMPLE_WARNING_N && <p className="text-xs text-wa">SAMPLE_TOO_SMALL · N={stats.n}; fewer than 200 eligible windows. Descriptive only; existing validation and score gates unchanged.</p>}
    {stats.n < 30 ? <p className="text-sm font-medium">Too early to judge calibration. Insufficient sample (N={stats.n}; 30 required for descriptive scores).</p> : <div className="grid grid-cols-2 gap-2 text-sm"><div>Brier score (lower is better)<p className="text-xl desk-num">{stats.brier?.toFixed(4)??"—"}</p></div><div>Direction accuracy<p className="text-xl desk-num">{pct(stats.accuracy)}</p></div><div>Expected calibration error<p className="text-xl desk-num">{pct(stats.ece)}</p></div><p className="text-xs text-muted-foreground">Lower is better; bin-based error depends on sample size. This is descriptive, not model validation.</p></div>}
    <FairMarketComparison paired={stats.paired} baseline={stats.version==="baseline-gauss"} />
    {stats.n<20 && <p className="text-sm text-muted-foreground">Calibration bins are locked: insufficient sample (N={stats.n}; 20 required).</p>}
    {stats.n>=20&&<details open={stats.n>=30} className="rounded-md border border-border p-2"><summary className="cursor-pointer font-medium text-sm">{stats.n<30?`Insufficient sample (N=${stats.n}) — inspect bins cautiously`:"Probability bins"}</summary><CalibrationPlot bins={stats.bins} /><div className="overflow-x-auto"><table role="table" className="desk-responsive-table w-full text-sm"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Predicted YES bin</th><th role="columnheader" scope="col">N</th><th role="columnheader" scope="col">Mean estimate</th><th role="columnheader" scope="col">Official YES rate</th></tr></thead><tbody role="rowgroup">{stats.bins.map(b=><tr role="row" key={b.label}><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Predicted YES bin</span><div className="desk-responsive-value">{b.label}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Sample count</span><div className="desk-responsive-value">{b.n}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Mean estimate</span><div className="desk-responsive-value">{pct(b.predicted)}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Official YES rate</span><div className="desk-responsive-value">{pct(b.actual)}</div></td></tr>)}</tbody></table></div></details>}
  </section>;
}
