import { liveCalibration, matchedBrierSkill, type CalibrationRecord } from "@/lib/desk/live-calibration";

export function FairMarketComparison({paired,baseline}:{paired:ReturnType<typeof liveCalibration>["paired"];baseline:boolean}) {
  const skill = matchedBrierSkill(paired.n, paired.forecastBrier, paired.marketBrier);
  return <div className="rounded-md border border-border p-3 text-sm" aria-label="Same-checkpoint market comparison">
    <h4 className="font-semibold">Does the forecast beat Kalshi’s prices?</h4>
    <p className="mt-1 text-muted-foreground">{paired.n} matched {paired.n===1?"window":"windows"} · {paired.missing} without usable quotes.</p>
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

export function LiveCalibrationPanel({rows,asset}:{rows:readonly CalibrationRecord[];asset:string}) {
  const stats=liveCalibration(rows,asset);
  const pct=(n:number|null)=>n===null?"—":(n*100).toFixed(1)+"%";
  return <section className="desk-card space-y-3" aria-label="Probability calibration against official outcomes">
    <h3 className="desk-label">{asset} · probability calibration</h3>
    <p className="text-xs text-muted-foreground">One on-time 12-minute forecast per settled window; up to 500 recent windows with the latest recorded model version. Includes non-entry forecasts. Not a guarantee of future accuracy.</p>
    <p className="text-sm">Model {stats.version??"—"} · {stats.n} eligible windows {stats.n<30?"· insufficient sample":""}</p>
    {stats.n < 30 ? <p className="text-sm font-medium">Too early to judge calibration. Insufficient sample (N={stats.n}; 30 required for descriptive scores).</p> : <div className="grid grid-cols-2 gap-2 text-sm"><div>Brier score (lower is better)<p className="text-xl desk-num">{stats.brier?.toFixed(4)??"—"}</p></div><div>Direction accuracy<p className="text-xl desk-num">{pct(stats.accuracy)}</p></div><div>Expected calibration error<p className="text-xl desk-num">{pct(stats.ece)}</p></div><p className="text-xs text-muted-foreground">Lower is better; bin-based error depends on sample size. This is descriptive, not model validation.</p></div>}
    <FairMarketComparison paired={stats.paired} baseline={stats.version==="baseline-gauss"} />
    {stats.n>0&&<details open={stats.n>=30} className="rounded-md border border-border p-2"><summary className="cursor-pointer font-medium text-sm">{stats.n<30?`Insufficient sample (N=${stats.n}) — inspect bins cautiously`:"Probability bins"}</summary><div className="overflow-x-auto"><table role="table" className="desk-responsive-table w-full text-sm"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Predicted YES bin</th><th role="columnheader" scope="col">N</th><th role="columnheader" scope="col">Mean estimate</th><th role="columnheader" scope="col">Official YES rate</th></tr></thead><tbody role="rowgroup">{stats.bins.map(b=><tr role="row" key={b.label}><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Predicted YES bin</span><div className="desk-responsive-value">{b.label}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Sample count</span><div className="desk-responsive-value">{b.n}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Mean estimate</span><div className="desk-responsive-value">{pct(b.predicted)}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Official YES rate</span><div className="desk-responsive-value">{pct(b.actual)}</div></td></tr>)}</tbody></table></div></details>}
  </section>;
}
