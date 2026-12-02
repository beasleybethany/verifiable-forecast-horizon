function object(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
}
const number = (v: unknown, min: number, max = Infinity): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
const rate = (v: unknown) => number(v, 0, 1);
const count = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;

function bins(value: unknown) {
  const values: Array<{ lo: number; hi: number; n: number; mean: number | null; observed: number | null }> = [];
  for (const raw of Array.isArray(value) ? value.slice(0, 16) : []) {
    const b = object(raw), lo = rate(b["lo"]), hi = rate(b["hi"]), n = count(b["n"]);
    if (lo == null || hi == null || lo >= hi || n == null) continue;
    values.push({ lo, hi, n, mean: n ? rate(b["meanP"]) : null, observed: n ? rate(b["observed"]) : null });
  }
  return values;
}

/** Public validation evidence: numeric summaries only, never raw model metadata, reasons or IDs. */
export function projectValidationEvidence(input: unknown) {
  const r = object(input);
  const date = typeof r["ran_at"] === "string" ? Date.parse(r["ran_at"]) : NaN;
  if (!Number.isFinite(date) || typeof r["passed"] !== "boolean") return null;
  const cal = object(r["calibration"]);
  return {
    ranAt: new Date(date).toISOString(), passed: r["passed"], samples: count(r["n_samples"]), excluded: count(r["n_excluded"]),
    modelBrier: rate(r["model_brier"]), baselineBrier: rate(r["baseline_brier"]),
    modelLogloss: number(r["model_logloss"], 0), baselineLogloss: number(r["baseline_logloss"], 0),
    improvement: number(r["brier_improvement"], -1, 1),
    modelEce: rate(cal["eceModel"]), baselineEce: rate(cal["eceBaseline"]),
    modelBins: bins(cal["model"]), baselineBins: bins(cal["baseline"]),
    folds: (Array.isArray(r["folds"]) ? r["folds"].slice(0, 16) : []).flatMap((raw) => {
      const f = object(raw), id = count(f["fold"]);
      return id == null || id === 0 ? [] : [{
        id, samples: count(f["nTest"]), modelBrier: rate(f["modelBrier"]), baselineBrier: rate(f["baselineBrier"]),
      }];
    }),
  };
}
export type PublicValidationEvidence = NonNullable<ReturnType<typeof projectValidationEvidence>>;
