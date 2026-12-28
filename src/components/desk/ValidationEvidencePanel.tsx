import { useQuery } from "@tanstack/react-query";
import { getPublicValidationEvidence, getPublicHistoricalCoverage } from "@/lib/desk-data.functions";
import { fmtCentralTimestamp } from "@/lib/desk/format";
import { getAsset, type AssetId } from "@/lib/desk/assets";
import { validationProgressLabels } from "@/lib/desk/validation-progress";
import { MARKS } from "@/lib/desk/forecast";
import { MODEL_CONFIG } from "@/lib/desk/model";

const score = (n: number | null) => n == null ? "—" : n.toFixed(4);
const percent = (n: number | null) => n == null ? "—" : (n * 100).toFixed(1) + "%";

export function ValidationEvidencePanel({ asset }: { asset: AssetId }) {
  const supported = getAsset(asset).kind === "crypto";
  const query = useQuery({
    enabled: supported,
    queryKey: ["stored-validation-evidence", asset],
    queryFn: () => getPublicValidationEvidence({ data: { asset } }),
    staleTime: 60_000,
    retry: 1,
  });
  const data = query.isError ? undefined : query.data;
  const coverage = useQuery({
    enabled: supported, queryKey: ["historical-candle-coverage"],
    queryFn: () => getPublicHistoricalCoverage(),
    staleTime: 15_000, retry: 1,
  });
  const latest = coverage.isSuccess ? coverage.data.assets.find(row => row.asset === asset)?.latest : null;
  const latestMs = latest ? Date.parse(latest) : NaN;
  const progress = validationProgressLabels(data?.samples);
  return (
    <section className="desk-card space-y-3 text-sm" aria-label="Recorded walk-forward validation">
      <h3 className="desk-label">Recorded walk-forward validation · {asset}</h3>
      {supported && <div className="space-y-2 rounded-md border border-border p-3">
        <h4 className="font-medium">Configured validation requirements</h4>
        <dl className="divide-y divide-border">
          <div className="flex flex-wrap justify-between gap-x-3 py-1.5"><dt>Eligible training samples (latest recorded run)</dt><dd className="font-mono tabular-nums">{progress.samples}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-3 py-1.5"><dt>Eligible training windows</dt><dd className="font-mono tabular-nums">{progress.windows}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-3 py-1.5"><dt>Required walk-forward folds</dt><dd>{progress.foldsRequired}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-3 py-1.5"><dt>Latest stored Coinbase 1-minute candle</dt><dd>{latest && Number.isFinite(latestMs) ? <time dateTime={latest}>{fmtCentralTimestamp(latestMs)}</time> : coverage.isPending ? "Checking…" : "Unavailable"}</dd></div>
        </dl>
        <p className="text-xs text-muted-foreground">Each finished 15-minute round can supply at most {MARKS.length} training samples. Reaching {MODEL_CONFIG.minSamples} samples takes at least {Math.ceil(MODEL_CONFIG.minSamples / MARKS.length)} fully usable rounds; missing prices or unverified official results can make it take longer. Having enough data is only the first step, not proof the forecast works.</p>
        <p className="text-xs text-muted-foreground">{progress.historical ? "Sample count is from the latest recorded run, not today's eligibility." : "No verified run sample count is currently available."} Live scored checkpoints and stored candles alone cannot establish the number of eligible training windows.</p>
      </div>}
      {!supported ? <p>Market data only — no forecast model validation configured.</p> : !data ? <><p role={query.isError ? "alert" : "status"}>{query.isPending ? "Checking validation history…" : query.isError ? "Validation evidence unavailable." : "No validation run recorded for this asset."}</p>{query.isError && <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="min-h-11 rounded-md border border-border px-3 text-xs hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry validation evidence"}</button>}</> : <>
        <p className="font-semibold">{data.passed ? "Recorded run passed its validation gates" : "Recorded run failed its validation gates"}</p>
        <p className="text-xs text-muted-foreground"><time dateTime={data.ranAt}>{fmtCentralTimestamp(Date.parse(data.ranAt))}</time> · {data.samples ?? "—"} samples, {data.excluded ?? "—"} excluded. This is a historical run, not proof of a currently validated model, a trading result, or a measured forecast interval.</p>
        <p className="text-xs text-muted-foreground">Walk-forward testing checks forecasts on later windows after training on earlier ones. The baseline is the comparison forecast, not your paper balance.</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt>Brier score (lower is better)</dt><dd>Model {score(data.modelBrier)} · baseline {score(data.baselineBrier)}</dd></div>
          <div><dt>Brier improvement (positive is better)</dt><dd>{score(data.improvement)}</dd></div>
          <div><dt>Log loss (lower is better)</dt><dd>Model {score(data.modelLogloss)} · baseline {score(data.baselineLogloss)}</dd></div>
          <div><dt>Calibration error (lower is better)</dt><dd>Model {score(data.modelEce)} · baseline {score(data.baselineEce)}</dd></div>
        </dl>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 underline">Walk-forward folds and calibration bins</summary>
          {data.folds.length > 0 && <div className="overflow-x-auto"><table role="table" className="desk-responsive-table desk-table w-full">
            <caption>Recorded test folds</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Fold</th><th role="columnheader" scope="col">Samples</th><th role="columnheader" scope="col">Model Brier</th><th role="columnheader" scope="col">Baseline Brier</th></tr></thead>
            <tbody role="rowgroup">{data.folds.map((f, index) => <tr role="row" key={index}><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Fold</span><div className="desk-responsive-value">{f.id}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Samples</span><div className="desk-responsive-value">{f.samples ?? "—"}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Model Brier</span><div className="desk-responsive-value">{score(f.modelBrier)}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Baseline Brier</span><div className="desk-responsive-value">{score(f.baselineBrier)}</div></td></tr>)}</tbody>
          </table></div>}
          {([["Model", data.modelBins], ["Baseline", data.baselineBins]] as const).map(([label, bins]) => bins.length ? <div key={label} className="mt-3 overflow-x-auto"><table role="table" className="desk-responsive-table desk-table w-full">
            <caption>{label} calibration bins</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Range</th><th role="columnheader" scope="col">Samples</th><th role="columnheader" scope="col">Mean forecast</th><th role="columnheader" scope="col">Observed rate</th></tr></thead>
            <tbody role="rowgroup">{bins.map((b, index) => <tr role="row" key={index}><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Range</span><div className="desk-responsive-value">{percent(b.lo)}–{percent(b.hi)}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Samples</span><div className="desk-responsive-value">{b.n}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Mean forecast</span><div className="desk-responsive-value">{percent(b.mean)}</div></td><td role="cell"><span aria-hidden="true" className="desk-responsive-label">Observed rate</span><div className="desk-responsive-value">{percent(b.observed)}</div></td></tr>)}</tbody>
          </table></div> : null)}
          {!data.folds.length && !data.modelBins.length && !data.baselineBins.length && <p>No detailed fold or bin evidence was returned.</p>}
        </details>
      </>}
    </section>
  );
}
