import { liveCalibration, type CalibrationRecord } from "@/lib/desk/live-calibration";

export function LiveCalibrationPanel({rows,asset}:{rows:readonly CalibrationRecord[];asset:string}) {
  const stats=liveCalibration(rows,asset);
  const pct=(n:number|null)=>n===null?"—":(n*100).toFixed(1)+"%";
  return <section className="desk-card space-y-3" aria-label="Probability calibration against official outcomes">
    <h3 className="desk-label">{asset} · probability calibration</h3>
    <p className="text-xs text-muted-foreground">One on-time 12-minute forecast per settled window; up to 500 recent windows with the latest recorded model version. Includes non-entry forecasts. Not a guarantee of future accuracy.</p>
    <p className="text-sm">Model {stats.version??"—"} · {stats.n} eligible windows {stats.n<30?"· insufficient sample":""}</p>
    {stats.n < 30 ? <p className="text-sm font-medium">Too early to judge calibration.</p> : <div className="grid grid-cols-2 gap-2 text-sm"><div>Brier score (lower is better)<p className="text-xl desk-num">{stats.brier?.toFixed(4)??"—"}</p></div><div>Direction accuracy<p className="text-xl desk-num">{pct(stats.accuracy)}</p></div></div>}
    {stats.n>0&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th scope="col">Predicted YES bin</th><th scope="col">N</th><th scope="col">Mean estimate</th><th scope="col">Official YES rate</th></tr></thead><tbody>{stats.bins.map(b=><tr key={b.label}><td>{b.label}</td><td>{b.n}</td><td>{pct(b.predicted)}</td><td>{pct(b.actual)}</td></tr>)}</tbody></table></div>}
  </section>;
}
