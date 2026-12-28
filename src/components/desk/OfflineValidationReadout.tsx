import type { AssetId } from "@/lib/desk/assets";
import snapshot from "@/lib/desk/offline-validation-20261228.json";
import { fmtCentralTimestamp } from "@/lib/desk/format";

/** An immutable dated offline research snapshot, not a production model receipt. */
export function OfflineValidationReadout({asset}:{asset:AssetId}) {
  const row=snapshot.assets.find(r=>r.asset===asset);
  if(!row)return null;
  const val=(v:number|null)=>v===null?"—":v.toFixed(4);
  return <section className="desk-card space-y-3 text-sm" aria-label="Historical offline validation study">
    <h3 className="desk-label">Historical offline validation study · {asset}</h3>
    <p className="font-semibold text-wa">{row.passed?"Offline study passed its gates":"Offline study failed its gates"}</p>
    <p>Tested {fmtCentralTimestamp(Date.parse(snapshot.testedAt))} using data up to {fmtCentralTimestamp(Date.parse(snapshot.cutoff))}. This is a dated research snapshot, not a production validation record or a current forecast.</p>
    <dl className="grid gap-2 sm:grid-cols-2">
      <div><dt>Eligible samples / separate rounds</dt><dd className="font-semibold">{row.samples} / {row.windows}</dd></div>
      <div><dt>Completed past-to-future test stages</dt><dd className="font-semibold">{row.folds} of 5</dd></div>
      <div><dt>Probability error (Brier; lower is better)</dt><dd>Model {val(row.modelBrier)} · baseline {val(row.baselineBrier)}</dd></div>
      <div><dt>Log loss (lower is better)</dt><dd>Model {val(row.modelLogloss)} · baseline {val(row.baselineLogloss)}</dd></div>
      <div><dt>Calibration error (lower is better)</dt><dd>Model {val(row.modelEce)} · baseline {val(row.baselineEce)}</dd></div>
      <div><dt>Source evidence</dt><dd>{row.candles} observed price candles · {row.outcomes} verified official market outcomes</dd></div>
    </dl>
    <p className="text-muted-foreground">The test used Horizon’s existing walk-forward research code. It compares the trained model against its simple baseline, not executable market prices, and does not establish profits.</p>
    <details><summary className="min-h-11 cursor-pointer py-2 font-medium">Checks without filled price gaps</summary><p>Existing training preparation filled {row.filledShortGaps} short gaps. Without filled candles, {row.observedOnlySamples} samples remained, and {row.observedOnlyFolds} of 5 stages ran. {row.observedOnlyFolds===0?"Insufficient observed history for this stricter study.":row.observedOnlyPassed?"The stricter offline study passed its gates.":"The stricter offline study failed its gates."}</p></details>
    <p className="text-xs text-muted-foreground">No model was promoted and no paper-entry, fee, risk or execution safeguards were changed. Newer production validation evidence is shown separately above.</p>
  </section>;
}
