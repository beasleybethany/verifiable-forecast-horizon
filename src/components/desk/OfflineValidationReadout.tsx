import type { AssetId } from "@/lib/desk/assets";
import snapshot from "@/lib/desk/offline-validation-20261228.json";
import comparison from "@/lib/desk/offline-market-comparison-20261228.json";
import { fmtCentralTimestamp } from "@/lib/desk/format";

/** An immutable dated offline research snapshot, not a production model receipt. */
export function OfflineValidationReadout({asset}:{asset:AssetId}) {
  const row=snapshot.assets.find(r=>r.asset===asset);
  if(!row)return null;
  const paired=comparison.assets.find(r=>r.asset===asset);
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
    {paired && <details className="border-t border-border pt-2">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">New: comparison with Kalshi's prices</summary>
      <div className="space-y-2">
        <p className="font-semibold">Not validated for predictions</p>
        <p>Historical development test through {fmtCentralTimestamp(Date.parse(comparison.cutoff))}. Each earlier group of rounds trained a candidate before testing on later rounds. This is not a final independent test.</p>
        <p>{paired.eligible} matched checkpoints across {paired.windows} separate rounds.</p>
        {paired.tested !== undefined ? <>
          <p>{paired.tested} checkpoints tested in {paired.folds} chronological stages. Lower probability error is better.</p>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt>Starter model</dt><dd>{val(paired.baselineBrier ?? null)}</dd></div>
            <div><dt>Kalshi midpoint</dt><dd>{val(paired.marketBrier ?? null)}</dd></div>
            <div><dt>75% market + 25% starter</dt><dd>{val(paired.blendBrier ?? null)}</dd></div>
            <div><dt>Learned market adjustment</dt><dd>{val(paired.residualBrier ?? null)}</dd></div>
          </dl>
          {paired.early && <p>First checkpoint (3 minutes into the round): starter {paired.early.baseCorrect}/{paired.early.n} right, Kalshi {paired.early.marketCorrect}/{paired.early.n}, blend {paired.early.blendCorrect}/{paired.early.n}.</p>}
          <p>Neither candidate cleared the minimum 0.002 probability-error improvement over the starter model. This is a probability test, not a profit test.</p>
        </> : <p>Too few independent rounds for the five-stage comparison.</p>}
        <p className="text-xs text-muted-foreground">Only matching recorded asks and official settlements were used. No live prices, model promotion, fee or risk changes.</p>
      </div>
    </details>}
    <p className="text-xs text-muted-foreground">No model was promoted and no paper-entry, fee, risk or execution safeguards were changed. Newer production validation evidence is shown separately above.</p>
  </section>;
}
