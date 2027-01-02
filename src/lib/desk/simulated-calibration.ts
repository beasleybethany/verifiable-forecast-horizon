import {
  calculateEducationPosition,
  type EducationAccountType,
  type EducationFeeType,
  type EducationPriceGrid,
} from "./education-calculator";

export const SIMULATED_CALIBRATION_KEY = "horizon.education.calibration.v1";
export const MAX_SIMULATED_SAMPLES = 200;
const SCHEMA_VERSION = 1;
export type SimulatedOutcome = "win" | "loss";
export interface SimulatedSampleInput {
  quantity: string;
  entryPrice: string;
  feeType: EducationFeeType;
  accountType: EducationAccountType;
  priceGrid: EducationPriceGrid;
  fractional: boolean;
  outcome: SimulatedOutcome;
}
export interface SimulatedSample extends SimulatedSampleInput {
  id: number;
}
export interface SimulatedLog {
  version: 1;
  samples: SimulatedSample[];
}
export type LogRead = { ok: true; log: SimulatedLog } | { ok: false; reason: string };
export function emptySimulatedLog(): SimulatedLog {
  return { version: SCHEMA_VERSION, samples: [] };
}
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}
const INPUT_KEYS = [
  "quantity",
  "entryPrice",
  "feeType",
  "accountType",
  "priceGrid",
  "fractional",
  "outcome",
] as const;

/** Validate raw browser data, then recompute fees using the independent educational engine. */
export function evaluateSimulatedSample(value: unknown) {
  if (
    !isObject(value) ||
    !exactKeys(value, INPUT_KEYS) ||
    (value["outcome"] !== "win" && value["outcome"] !== "loss")
  )
    return {
      ok: false as const,
      errors: ["Choose a hypothetical outcome and complete the sample fields."],
    };
  const result = calculateEducationPosition({
    // Fixed illustrative values required by the engine's unrelated cap calculation;
    // no actual balance, risk policy, or personal amount enters this log.
    quantity: value["quantity"] as string,
    entryPrice: value["entryPrice"] as string,
    feeType: value["feeType"] as EducationFeeType,
    accountType: value["accountType"] as EducationAccountType,
    priceGrid: value["priceGrid"] as EducationPriceGrid,
    fractional: value["fractional"] as boolean,
    bankroll: "1",
    riskPercent: "0",
  });
  if (!result.ok) return result;
  return {
    ok: true as const,
    input: value as unknown as SimulatedSampleInput,
    rawCost: result.entry.rawCostDollars,
    totalCost: result.entry.totalCostDollars,
    fee: result.entry.totalFeeDollars,
    breakEvenPercent: result.settlement.breakEvenPercent,
    payout: result.settlement.payoutIfWinsDollars,
  };
}

export function readSimulatedLog(raw: string | null): LogRead {
  if (raw === null) return { ok: true, log: emptySimulatedLog() };
  // Bound work before JSON parsing and reject unknown or damaged data as a whole.
  if (typeof raw !== "string" || raw.length > 100_000)
    return { ok: false, reason: "Saved sample log is too large." };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isObject(parsed) ||
      !exactKeys(parsed, ["version", "samples"]) ||
      parsed["version"] !== SCHEMA_VERSION ||
      !Array.isArray(parsed["samples"]) ||
      parsed["samples"].length > MAX_SIMULATED_SAMPLES
    )
      return { ok: false, reason: "Saved sample log format is unsupported." };
    const ids = new Set<number>();
    const samples: SimulatedSample[] = [];
    for (const row of parsed["samples"]) {
      if (
        !isObject(row) ||
        !exactKeys(row, ["id", ...INPUT_KEYS]) ||
        typeof row["id"] !== "number" ||
        !Number.isSafeInteger(row["id"]) ||
        row["id"] < 1 ||
        row["id"] > 1_000_000_000 ||
        ids.has(row["id"])
      )
        return { ok: false, reason: "Saved sample identifiers are invalid." };
      const { id, ...input } = row;
      const checked = evaluateSimulatedSample(input);
      if (!checked.ok) return { ok: false, reason: "Saved sample values are invalid." };
      ids.add(id);
      samples.push({ id, ...checked.input });
    }
    return { ok: true, log: { version: SCHEMA_VERSION, samples } };
  } catch {
    return { ok: false, reason: "Saved sample log could not be read." };
  }
}
export function addSimulatedSample(log: SimulatedLog, input: unknown) {
  if (log.samples.length >= MAX_SIMULATED_SAMPLES)
    return {
      ok: false as const,
      errors: ["Sample log is full. Remove a sample before adding another."],
    };
  const checked = evaluateSimulatedSample(input);
  if (!checked.ok) return checked;
  const id = Math.max(0, ...log.samples.map((row) => row["id"])) + 1;
  if (id > 1_000_000_000)
    return { ok: false as const, errors: ["Sample numbering limit reached."] };
  return {
    ok: true as const,
    log: { ...log, samples: [...log.samples, { id, ...checked.input }] },
  };
}
/** Engine dollar values are nonnegative exact decimals, with at most 6 fractional places. */
function microDollars(value: string) {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) throw new Error("Invalid engine dollar amount");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}
function pct(numerator: bigint, denominator: bigint, upward: boolean): string {
  const scaled = numerator * 1_000_000n;
  const rounded = upward
    ? (scaled + denominator - 1n) / denominator
    : (scaled + denominator / 2n) / denominator;
  return (
    (rounded / 10_000n).toString() +
    "." +
    (rounded % 10_000n).toString().padStart(4, "0").replace(/0+$/, "").padEnd(2, "0") +
    "%"
  );
}
/** Payout weights equal contract quantity. Costs are exact, not averages of rounded percentages. */
export function summarizeSimulatedLog(log: SimulatedLog) {
  if (!log.samples.length)
    return {
      count: 0,
      wins: 0,
      losses: 0,
      sampleWinRate: null,
      contractWinRate: null,
      weightedPriceImplied: null,
      weightedBreakEven: null,
    };
  let wins = 0;
  let payoutCapacity = 0n,
    wonPayout = 0n,
    rawCost = 0n,
    allInCost = 0n;
  for (const row of log.samples) {
    const { id: _id, ...input } = row;
    const checked = evaluateSimulatedSample(input);
    if (!checked.ok) throw new Error("Invalid simulated sample");
    const payout = microDollars(checked.payout);
    payoutCapacity += payout;
    rawCost += microDollars(checked.rawCost);
    allInCost += microDollars(checked.totalCost);
    if (row.outcome === "win") {
      wins++;
      wonPayout += payout;
    }
  }
  const count = log.samples.length;
  return {
    count,
    wins,
    losses: count - wins,
    sampleWinRate: pct(BigInt(wins), BigInt(count), false),
    contractWinRate: pct(wonPayout, payoutCapacity, false),
    weightedPriceImplied: pct(rawCost, payoutCapacity, false),
    weightedBreakEven: pct(allInCost, payoutCapacity, true),
  };
}
