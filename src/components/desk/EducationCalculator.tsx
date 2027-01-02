import { useState, type ReactNode } from "react";
import {
  calculateEducationPosition,
  type EducationCalculatorInput,
} from "@/lib/desk/education-calculator";

const initialInput: EducationCalculatorInput = {
  quantity: "100",
  entryPrice: "0.50",
  bankroll: "1000",
  riskPercent: "2",
  feeType: "taker_7pct",
  accountType: "direct",
  priceGrid: "whole_cent",
  fractional: false,
};
const fieldClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring";
const feeOptions = [
  { value: "taker_7pct", label: "Taker · 7% model coefficient" },
  { value: "maker_0pct", label: "Resting maker · zero model fee" },
  { value: "maker_1_75pct", label: "Resting maker · 1.75% model rate (example)" },
] as const;

function dollars(value: string) {
  const sign = value.startsWith("-") ? "-" : "";
  const unsigned = value.replace(/^-/, "");
  const [integer, fraction = ""] = unsigned.split(".");
  const decimals = fraction.replace(/0+$/, "").padEnd(2, "0");
  return sign + "$" + integer + "." + decimals;
}
function percentage(value: string) {
  return value.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") + "%";
}
function Readout({
  label,
  children,
  prominent = false,
}: {
  label: string;
  children: ReactNode;
  prominent?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-md border border-border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`mt-1 break-words font-mono ${prominent ? "text-lg font-semibold" : "text-sm"}`}
      >
        {children}
      </dd>
    </div>
  );
}

export function EducationCalculator() {
  const [input, setInput] = useState<EducationCalculatorInput>(initialInput);
  const update = <K extends keyof EducationCalculatorInput>(
    key: K,
    value: EducationCalculatorInput[K],
  ) => setInput((previous) => ({ ...previous, [key]: value }));
  const result = calculateEducationPosition(input);
  const numericField = (
    key:
      | "quantity"
      | "entryPrice"
      | "bankroll"
      | "riskPercent"
      | "bestBid"
      | "bestAsk"
      | "exitPrice"
      | "exitBestBid",
    label: string,
    placeholder?: string,
  ) => (
    <label className="grid min-w-0 gap-1 text-sm">
      <span>{label}</span>
      <input
        className={fieldClass}
        inputMode="decimal"
        type="text"
        value={input[key] ?? ""}
        placeholder={placeholder}
        onChange={(event) => update(key, event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
    </label>
  );
  return (
    <section
      className="desk-card grid min-w-0 gap-4"
      aria-labelledby="education-calculator-heading"
    >
      <div>
        <div className="desk-label">Educational calculator · hypothetical only</div>
        <h3 id="education-calculator-heading" className="mt-1 text-lg font-semibold">
          Fee, spread &amp; position risk calculator
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          See what a sample binary contract might cost, what you could lose and the win rate needed
          to break even. It does not use your account, forecast, balance or live quotes, and cannot
          place an order.
        </p>
      </div>
      <fieldset className="grid min-w-0 gap-3">
        <legend className="mb-2 font-semibold text-sm">Example inputs</legend>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {numericField("entryPrice", "Contract entry price ($)", "0.50")}
          {numericField("quantity", "Sample contracts", "100")}
          <label className="grid min-w-0 gap-1 text-sm">
            <span>Fee scenario</span>
            <select
              className={fieldClass}
              value={input.feeType}
              onChange={(event) =>
                update("feeType", event.target.value as EducationCalculatorInput["feeType"])
              }
            >
              {feeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            <span>Balance precision scenario</span>
            <select
              className={fieldClass}
              value={input.accountType}
              onChange={(event) =>
                update("accountType", event.target.value as EducationCalculatorInput["accountType"])
              }
            >
              <option value="direct">Direct member · $0.0001</option>
              <option value="non_direct">Non-direct member · $0.01</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            <span>Hypothetical price grid</span>
            <select
              className={fieldClass}
              value={input.priceGrid}
              onChange={(event) =>
                update("priceGrid", event.target.value as EducationCalculatorInput["priceGrid"])
              }
            >
              <option value="whole_cent">Whole cent · $0.01</option>
              <option value="tapered">Tapered · $0.001 edges, $0.01 center</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            <span>Contract quantity type</span>
            <select
              className={fieldClass}
              value={input.fractional ? "fractional" : "whole"}
              onChange={(event) => update("fractional", event.target.value === "fractional")}
            >
              <option value="whole">Whole contracts</option>
              <option value="fractional">Fractional · 0.01 contracts</option>
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset className="grid min-w-0 gap-3 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-semibold">Hypothetical loss budget</legend>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {numericField("bankroll", "Example bankroll ($)", "1000")}
          {numericField("riskPercent", "Chosen maximum loss (%)", "2")}
        </div>
        <p className="text-xs text-muted-foreground">
          This is your selected arithmetic cap, not a suggested amount to trade. Losing the entire
          purchase cost and fees is possible.
        </p>
      </fieldset>
      <details className="min-w-0 rounded-md border border-border p-3">
        <summary className="min-h-11 cursor-pointer py-2 font-medium">
          Optional spread and early-exit example
        </summary>
        <p className="mb-3 text-sm text-muted-foreground">
          Enter example bid and ask for the same side and moment, and an optional hypothetical
          selling price. These are not live market prices.
        </p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {numericField("bestBid", "Example best bid ($)", "0.48")}
          {numericField("bestAsk", "Example best ask ($)", "0.50")}
          {numericField("exitPrice", "Example sell price ($)", "0.62")}
          {numericField("exitBestBid", "Example exit best bid ($)", "0.62")}
          <label className="grid min-w-0 gap-1 text-sm sm:col-span-2">
            <span>Exit fee scenario</span>
            <select
              className={fieldClass}
              value={input.exitFeeType ?? ""}
              onChange={(event) =>
                update(
                  "exitFeeType",
                  (event.target.value || undefined) as EducationCalculatorInput["exitFeeType"],
                )
              }
            >
              <option value="">Same fee scenario as entry</option>
              {feeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>
      {!result.ok ? (
        <div className="rounded-md border border-border p-3 text-sm" role="status">
          <strong>Check these inputs</strong>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {result.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          {result.entry.crossesQuote === true && (
            <p className="rounded-md border border-border p-3 text-sm" role="status">
              <strong>Crossing the spread:</strong> this sample buy meets or exceeds the supplied
              ask, so the calculator uses the standard taker model even if you chose a resting maker
              fee.
            </p>
          )}
          <div>
            <h4 className="mb-2 text-sm font-semibold">If held to settlement</h4>
            <dl className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
              <Readout label="Total entry cost incl. fee" prominent>
                {dollars(result.entry.totalCostDollars)}
              </Readout>
              <Readout label="Maximum loss" prominent>
                {dollars(result.settlement.maxLossDollars)}
              </Readout>
              <Readout label="Break-even win rate" prominent>
                {percentage(result.settlement.breakEvenPercent)}
              </Readout>
              <Readout label="Entry price × quantity">
                {dollars(result.entry.rawCostDollars)}
              </Readout>
              <Readout label="Estimated entry fee">{dollars(result.entry.totalFeeDollars)}</Readout>
              <Readout label="Payout if correct">
                {dollars(result.settlement.payoutIfWinsDollars)}
              </Readout>
              <Readout label="Profit if correct">
                {dollars(result.settlement.profitIfWinsDollars)}
              </Readout>
              <Readout label="Wins to offset one loss">
                {result.settlement.winsNeededToOffsetOneLoss ?? "No positive win profit"}
              </Readout>
            </dl>
            <figure className="mt-3 grid gap-2 rounded-md border border-border p-3">
              <figcaption className="text-sm font-medium">Asymmetric risk meter</figcaption>
              <div
                className="flex h-3 overflow-hidden rounded-full border border-border bg-secondary"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-primary"
                  style={{ width: Math.min(100, Number(result.settlement.breakEvenPercent)) + "%" }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                The filled portion represents the break-even win rate,{" "}
                {percentage(result.settlement.breakEvenPercent)}. If it reaches 100%, the example
                has no positive net win profit. Before fees, a 90¢ purchase loses nine times its
                winning profit; at 95¢ the ratio is nineteen times. Fees raise the required win
                rate.
              </p>
            </figure>
            <p className="mt-2 text-xs text-muted-foreground">
              Break-even is the win frequency needed over many identical hypothetical entries, not
              Horizon’s predicted probability. The model does not guarantee a fill or a win.
            </p>
          </div>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Loss budget comparison</h4>
            <dl className="grid min-w-0 grid-cols-2 gap-2">
              <Readout label="Your example cap">{dollars(result.risk.capDollars)}</Readout>
              <Readout label="Sample cost as % of bankroll">
                {percentage(result.risk.positionRiskPercent)}
              </Readout>
              <Readout label="Mathematical quantity within cap">{result.risk.maxQuantity}</Readout>
              <Readout label="Estimated capped entry cost">
                {dollars(result.risk.maxQuantityCostDollars)}
              </Readout>
            </dl>
            <p className="mt-2 text-sm">
              <strong>
                {result.risk.withinCap ? "Within the entered cap." : "Above the entered cap."}
              </strong>{" "}
              The capacity is a mathematical ceiling, not a recommendation to take that position.
            </p>
          </div>
          {(result.spread || result.exit) && (
            <div>
              <h4 className="mb-2 text-sm font-semibold">Spread and exit illustration</h4>
              <dl className="grid min-w-0 grid-cols-2 gap-2">
                {result.spread && (
                  <>
                    <Readout label="Quoted spread per contract">
                      {dollars(result.spread.spreadDollars)}
                    </Readout>
                    <Readout label="Spread cost for sample size">
                      {dollars(result.spread.spreadCostDollars)}
                    </Readout>
                  </>
                )}
                {result.exit && (
                  <>
                    <Readout label="Estimated exit fee">
                      {dollars(result.exit.totalFeeDollars)}
                    </Readout>
                    <Readout label="Net proceeds after exit fee">
                      {dollars(result.exit.netProceedsDollars)}
                    </Readout>
                    <Readout label="Result after both fees">
                      {dollars(result.exit.profitDollars)}
                    </Readout>
                  </>
                )}
              </dl>
              {result.exit?.crossesQuote && (
                <p className="mt-2 text-sm">
                  The sample sell meets or falls below the supplied exit bid, so it uses the
                  standard taker model.
                </p>
              )}
            </div>
          )}
        </>
      )}
      <details className="rounded-md border border-border p-3">
        <summary className="min-h-11 cursor-pointer py-2 font-medium">
          Pro desk mechanics · assumptions
        </summary>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li>
            Standard model fee: 0.07 × quantity × price × (1 − price). The designated-maker example
            uses 0.0175; zero model fee does not always mean zero rounding adjustment.
          </li>
          <li>
            Single illustrative fill: round the model fee upward to six decimal dollar places, then
            align the balance change to the selected precision. Split fills, fee rebates,
            multipliers, waivers and special series may differ.
          </li>
          <li>
            A limit price crossing the book can fill immediately as a taker. Resting orders may not
            fill or may fill during adverse price movement; a quoted spread alone does not establish
            depth or execution.
          </li>
          <li>
            Settlement illustrated as $1 per winning contract and $0 per losing contract, with no
            settlement fee assumed. Early exit deducts a second modeled fee from sale proceeds;
            there is no guarantee of liquidity.
          </li>
          <li>
            Current market price intervals are defined by its own price ranges; the two grids shown
            are hypothetical examples, not verified current market metadata.
          </li>
        </ul>
        <div className="mt-3 flex flex-col gap-1 sm:flex-row sm:flex-wrap">
          <a
            className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm underline"
            href="https://kalshi.com/fee-schedule"
            target="_blank"
            rel="noopener noreferrer"
          >
            Official fee schedule
          </a>
          <a
            className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm underline"
            href="https://docs.kalshi.com/getting_started/fee_rounding"
            target="_blank"
            rel="noopener noreferrer"
          >
            Fee rounding
          </a>
          <a
            className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm underline"
            href="https://docs.kalshi.com/getting_started/fixed_point_migration"
            target="_blank"
            rel="noopener noreferrer"
          >
            Price and quantity grids
          </a>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Source schedule reviewed January 2, 2027. This calculator is educational, separate from
          the website’s forecast fees and paper ledger, and not financial advice.
        </p>
      </details>
      <button
        type="button"
        className="min-h-11 justify-self-start rounded-md border border-border px-3 text-sm hover:bg-secondary"
        onClick={() => setInput(initialInput)}
      >
        Reset sample
      </button>
    </section>
  );
}
