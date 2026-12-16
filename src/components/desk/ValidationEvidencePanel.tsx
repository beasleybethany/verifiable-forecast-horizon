import { useQuery } from "@tanstack/react-query";
import { getPublicValidationEvidence } from "@/lib/desk-data.functions";
import type { AssetId } from "@/lib/desk/assets";

const score = (n: number | null) => n == null ? "—" : n.toFixed(4);
const percent = (n: number | null) => n == null ? "—" : (n * 100).toFixed(1) + "%";

export function ValidationEvidencePanel({ asset }: { asset: AssetId }) {
  const query = useQuery({
    queryKey: ["stored-validation-evidence", asset],
    queryFn: () => getPublicValidationEvidence({ data: { asset } }),
    staleTime: 60_000,
    retry: 1,
  });
  const data = query.isError ? undefined : query.data;
  return (
    <section className="desk-card space-y-3 text-sm" aria-label="Recorded walk-forward validation">
      <h3 className="desk-label">Recorded walk-forward validation · {asset}</h3>
      {!data ? <><p role={query.isError ? "alert" : "status"}>{query.isPending ? "Checking validation history…" : query.isError ? "Validation evidence unavailable." : "No validation run recorded for this asset."}</p>{query.isError && <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="min-h-11 rounded-md border border-border px-3 text-xs hover:bg-secondary disabled:opacity-50">{query.isFetching ? "Retrying…" : "Retry validation evidence"}</button>}</> : <>
        <p className="font-semibold">{data.passed ? "Recorded run passed its validation gates" : "Recorded run failed its validation gates"}</p>
        <p className="text-xs text-muted-foreground"><time dateTime={data.ranAt}>{data.ranAt}</time> · {data.samples ?? "—"} samples, {data.excluded ?? "—"} excluded. This is a historical run, not proof of a currently validated model, a trading result, or a measured forecast interval.</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt>Brier score (lower is better)</dt><dd>Model {score(data.modelBrier)} · baseline {score(data.baselineBrier)}</dd></div>
          <div><dt>Brier improvement (positive is better)</dt><dd>{score(data.improvement)}</dd></div>
          <div><dt>Log loss (lower is better)</dt><dd>Model {score(data.modelLogloss)} · baseline {score(data.baselineLogloss)}</dd></div>
          <div><dt>Calibration error (lower is better)</dt><dd>Model {score(data.modelEce)} · baseline {score(data.baselineEce)}</dd></div>
        </dl>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 underline">Walk-forward folds and calibration bins</summary>
          {data.folds.length > 0 && <div className="overflow-x-auto"><table className="desk-table w-full">
            <caption>Recorded test folds</caption><thead><tr><th scope="col">Fold</th><th scope="col">Samples</th><th scope="col">Model Brier</th><th scope="col">Baseline Brier</th></tr></thead>
            <tbody>{data.folds.map((f, index) => <tr key={index}><td>{f.id}</td><td>{f.samples ?? "—"}</td><td>{score(f.modelBrier)}</td><td>{score(f.baselineBrier)}</td></tr>)}</tbody>
          </table></div>}
          {([["Model", data.modelBins], ["Baseline", data.baselineBins]] as const).map(([label, bins]) => bins.length ? <div key={label} className="mt-3 overflow-x-auto"><table className="desk-table w-full">
            <caption>{label} calibration bins</caption><thead><tr><th scope="col">Range</th><th scope="col">Samples</th><th scope="col">Mean forecast</th><th scope="col">Observed rate</th></tr></thead>
            <tbody>{bins.map((b, index) => <tr key={index}><td>{percent(b.lo)}–{percent(b.hi)}</td><td>{b.n}</td><td>{percent(b.mean)}</td><td>{percent(b.observed)}</td></tr>)}</tbody>
          </table></div> : null)}
          {!data.folds.length && !data.modelBins.length && !data.baselineBins.length && <p>No detailed fold or bin evidence was returned.</p>}
        </details>
      </>}
    </section>
  );
}
