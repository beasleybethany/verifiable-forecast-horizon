import { useEffect, useState, type FormEvent } from "react";
import {
  SIMULATED_CALIBRATION_KEY,
  MAX_SIMULATED_SAMPLES,
  addSimulatedSample,
  emptySimulatedLog,
  evaluateSimulatedSample,
  readSimulatedLog,
  summarizeSimulatedLog,
  type SimulatedLog,
  type SimulatedSampleInput,
} from "@/lib/desk/simulated-calibration";

type Draft = Omit<SimulatedSampleInput, "outcome"> & {
  outcome: "" | SimulatedSampleInput["outcome"];
};
const initial: Draft = {
  entryPrice: "0.50",
  quantity: "100",
  feeType: "taker_7pct",
  accountType: "direct",
  priceGrid: "whole_cent",
  fractional: false,
  outcome: "",
};
const fieldClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring";
const buttonClass =
  "min-h-11 min-w-11 rounded-md border border-border px-3 py-2 text-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";
const feeNames: Record<SimulatedSampleInput["feeType"], string> = {
  taker_7pct: "Taker · standard 7% model",
  maker_0pct: "Assumed resting maker · zero model fee",
  maker_1_75pct: "Assumed resting maker · 1.75% model example",
};

type Loaded =
  | { kind: "loading" }
  | { kind: "ready"; raw: string | null; log: SimulatedLog }
  | { kind: "invalid"; raw: string; reason: string }
  | { kind: "unavailable" };
type Confirmation = { kind: "all" } | { kind: "one"; id: number };
function readBrowserState(): Loaded {
  try {
    const raw = localStorage.getItem(SIMULATED_CALIBRATION_KEY);
    const decoded = readSimulatedLog(raw);
    if (decoded.ok) return { kind: "ready", raw, log: decoded.log };
    return { kind: "invalid", raw: raw!, reason: decoded.reason };
  } catch {
    return { kind: "unavailable" };
  }
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-mono text-sm font-semibold">{value}</dd>
    </div>
  );
}

export function SimulatedCalibrationLog() {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [draft, setDraft] = useState<Draft>(initial);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setLoaded(readBrowserState());
    const sync = (event: StorageEvent) => {
      if (event.key === SIMULATED_CALIBRATION_KEY || event.key === null) {
        setConfirmation(null);
        setLoaded(readBrowserState());
        setMessage("The local sample log changed in another tab.");
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setMessage("");
  };

  function save(next: SimulatedLog, notice: string): boolean {
    if (loaded.kind !== "ready" && loaded.kind !== "invalid") return false;
    try {
      // Do not overwrite another tab's newer sample or an unreadable log
      // unless it is the exact bytes the user just agreed to discard.
      if (localStorage.getItem(SIMULATED_CALIBRATION_KEY) !== loaded.raw) {
        setLoaded(readBrowserState());
        setConfirmation(null);
        setMessage("The saved log changed. Review it before retrying.");
        return false;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(SIMULATED_CALIBRATION_KEY, raw);
      setLoaded({ kind: "ready", raw, log: next });
      setConfirmation(null);
      setMessage(notice);
      return true;
    } catch {
      setMessage("Browser storage could not save this change. No successful save was recorded.");
      return false;
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loaded.kind !== "ready" || confirmation) return;
    const result = addSimulatedSample(loaded.log, draft);
    if (!result.ok) {
      setMessage(result.errors.join(" "));
      return;
    }
    if (save(result.log, "Hypothetical sample saved on this browser.")) setDraft(initial);
  }

  function confirmRemoval() {
    if (confirmation?.kind === "all") {
      save(emptySimulatedLog(), "Local simulated sample log cleared.");
    } else if (confirmation?.kind === "one" && loaded.kind === "ready") {
      const id = confirmation.id;
      save(
        { ...loaded.log, samples: loaded.log.samples.filter((sample) => sample.id !== id) },
        "One hypothetical sample removed.",
      );
    }
  }

  const summary = loaded.kind === "ready" ? summarizeSimulatedLog(loaded.log) : null;
  const numeric = (key: "entryPrice" | "quantity", label: string) => (
    <label className="grid min-w-0 gap-1 text-sm">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        className={fieldClass}
        value={draft[key]}
        onChange={(event) => update(key, event.target.value)}
      />
    </label>
  );

  return (
    <section
      className="desk-card grid min-w-0 gap-4"
      aria-labelledby="simulated-calibration-heading"
    >
      <div>
        <div className="desk-label">Educational · synthetic examples only</div>
        <h3 id="simulated-calibration-heading" className="mt-1 text-lg font-semibold">
          Simulated outcome & break-even log
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Compare made-up settled outcomes with the mathematical all-in threshold. This separate
          browser-only log is not your actual account, practice trade ledger, official settlement
          history, or model calibration. Do not enter personal financial or real trade data.
        </p>
      </div>
      {loaded.kind === "loading" && (
        <p className="text-sm" role="status">
          Loading local sample log…
        </p>
      )}
      {loaded.kind === "unavailable" && (
        <p role="status" className="text-sm">
          Browser storage is unavailable. Samples cannot be saved. No account or server copy exists.
        </p>
      )}
      {loaded.kind === "invalid" && (
        <div className="min-w-0 rounded border border-border p-3 text-sm">
          <p>
            {loaded.reason} It has not been overwritten. Clear the separate sample log only if you
            no longer need its saved contents.
          </p>
          <button
            type="button"
            className={buttonClass + " mt-2"}
            onClick={() => setConfirmation({ kind: "all" })}
          >
            Clear unreadable sample log
          </button>
        </div>
      )}
      {loaded.kind === "ready" && summary && (
        <>
          <form onSubmit={add} className="grid min-w-0 gap-3">
            <fieldset disabled={!!confirmation} className="grid min-w-0 gap-3">
              <legend className="mb-2 text-sm font-semibold">
                Add one hypothetical settled sample
              </legend>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                {numeric("entryPrice", "Sample entry price ($)")}
                {numeric("quantity", "Sample quantity")}
                <label className="grid min-w-0 gap-1 text-sm">
                  <span>Sample fee scenario</span>
                  <select
                    className={fieldClass}
                    value={draft.feeType}
                    onChange={(event) => update("feeType", event.target.value as Draft["feeType"])}
                  >
                    {(Object.keys(feeNames) as Draft["feeType"][]).map((value) => (
                      <option key={value} value={value}>
                        {feeNames[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-sm">
                  <span>Sample balance precision</span>
                  <select
                    className={fieldClass}
                    value={draft.accountType}
                    onChange={(event) =>
                      update("accountType", event.target.value as Draft["accountType"])
                    }
                  >
                    <option value="direct">Direct · $0.0001</option>
                    <option value="non_direct">Non-direct · $0.01</option>
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-sm">
                  <span>Sample price grid</span>
                  <select
                    className={fieldClass}
                    value={draft.priceGrid}
                    onChange={(event) =>
                      update("priceGrid", event.target.value as Draft["priceGrid"])
                    }
                  >
                    <option value="whole_cent">Whole cent</option>
                    <option value="tapered">Tapered (hypothetical)</option>
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-sm">
                  <span>Sample quantity type</span>
                  <select
                    className={fieldClass}
                    value={draft.fractional ? "fractional" : "whole"}
                    onChange={(event) => update("fractional", event.target.value === "fractional")}
                  >
                    <option value="whole">Whole contracts</option>
                    <option value="fractional">Fractional · 0.01</option>
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-sm">
                  <span>Hypothetical outcome</span>
                  <select
                    className={fieldClass}
                    value={draft.outcome}
                    onChange={(event) => update("outcome", event.target.value as Draft["outcome"])}
                  >
                    <option value="">Choose a made-up outcome</option>
                    <option value="win">Sample wins ($1 payout)</option>
                    <option value="loss">Sample loses ($0 payout)</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                The selected fee role is an assumption, not a verified fill. Each sample is a single
                illustrative fill held to settlement; no exit, rebate, live price, verified account
                or market-specific fee adjustment is included.
              </p>
              <button
                className={buttonClass + " justify-self-start"}
                type="submit"
                disabled={loaded.log.samples.length >= MAX_SIMULATED_SAMPLES}
              >
                Add hypothetical sample
              </button>
            </fieldset>
          </form>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Sample comparison</h4>
            <dl className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
              <Field label="Sample count" value={String(summary.count)} />
              <Field label="Winning samples" value={String(summary.wins)} />
              <Field label="Losing samples" value={String(summary.losses)} />
              <Field label="Win rate per sample" value={summary.sampleWinRate ?? "NOT AVAILABLE"} />
              <Field
                label="Quantity-weighted win rate"
                value={summary.contractWinRate ?? "NOT AVAILABLE"}
              />
              <Field
                label="Quantity-weighted price-implied"
                value={summary.weightedPriceImplied ?? "NOT AVAILABLE"}
              />
              <Field
                label="Quantity-weighted all-in break-even"
                value={summary.weightedBreakEven ?? "NOT AVAILABLE"}
              />
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              The comparable weighted figures use winning payout capacity divided by total payout
              capacity; total sample price cost before fees divided by that capacity; and total
              modeled entry cost including fees divided by that capacity. Break-even rounds upward.
              The separate per-sample rate counts every row once, even when quantities differ.
              User-created examples are selected, may be correlated, and cannot establish real
              profitability, a reliable true probability, or future performance.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {summary.count} of {MAX_SIMULATED_SAMPLES} rows used. Stored exclusively in this
              browser until removed or browser data is cleared.
            </p>
          </div>
          {loaded.log.samples.length > 0 && (
            <div className="min-w-0 space-y-2">
              <h4 className="font-semibold text-sm">Saved hypothetical samples</h4>
              <ul className="min-w-0 space-y-2">
                {[...loaded.log.samples].reverse().map((sample) => {
                  const { id, ...input } = sample;
                  const checked = evaluateSimulatedSample(input);
                  if (!checked.ok) return null;
                  return (
                    <li
                      key={id}
                      className="min-w-0 space-y-2 rounded-md border border-border p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong>
                          Sample {id} · {sample.outcome === "win" ? "Win" : "Loss"}
                        </strong>
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={!!confirmation}
                          onClick={() => setConfirmation({ kind: "one", id })}
                        >
                          Remove sample {id}
                        </button>
                      </div>
                      <p className="break-words">
                        {sample.quantity} contracts at {"$" + sample.entryPrice} ·{" "}
                        {feeNames[sample.feeType]}
                      </p>
                      <p className="break-words text-muted-foreground">
                        Modeled cost {"$" + checked.totalCost} · break-even{" "}
                        {checked.breakEvenPercent}%
                      </p>
                    </li>
                  );
                })}
              </ul>
              <button
                className={buttonClass}
                type="button"
                disabled={!!confirmation}
                onClick={() => setConfirmation({ kind: "all" })}
              >
                Clear all sample rows
              </button>
            </div>
          )}
        </>
      )}
      {confirmation && (
        <div
          className="min-w-0 rounded-md border border-border p-3 text-sm"
          role="group"
          aria-label="Confirm local sample removal"
        >
          <p>
            <strong>
              {confirmation.kind === "all"
                ? "Remove the entire separate local sample log?"
                : "Remove this one hypothetical sample?"}
            </strong>{" "}
            This cannot be undone. No practice trades, forecasts, official results, account data or
            server records will change.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={confirmRemoval}>
              {confirmation.kind === "all" ? "Confirm clear sample log" : "Confirm sample removal"}
            </button>
            <button type="button" className={buttonClass} onClick={() => setConfirmation(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <p className="text-sm" role="status">
        {message}
      </p>
    </section>
  );
}
