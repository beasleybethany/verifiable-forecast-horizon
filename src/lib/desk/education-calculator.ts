/**
 * Standalone hypothetical long event-contract math for education only.
 * No production fee, risk, market, account, API, order or data dependencies.
 * Assumes one illustrative entry fill and optional independent exit fill,
 * multiplier 1, no rebate or other fees. Not a quote, sizing recommendation,
 * promised fill, or guarantee that an account/market uses these settings.
 * Sources (verified 2027-01-02):
 * https://kalshi.com/docs/kalshi-fee-schedule.pdf (effective 2026-07-07)
 * https://docs.kalshi.com/getting_started/fee_rounding
 * https://docs.kalshi.com/getting_started/fixed_point_migration
 */
export type EducationFeeType = "taker_7pct" | "maker_0pct" | "maker_1_75pct";
export type EducationAccountType = "direct" | "non_direct";
export type EducationPriceGrid = "whole_cent" | "tapered";

export interface EducationCalculatorInput {
  quantity: string;
  entryPrice: string;
  bankroll: string;
  riskPercent: string;
  feeType: EducationFeeType;
  accountType: EducationAccountType;
  priceGrid: EducationPriceGrid;
  fractional: boolean;
  bestBid?: string;
  bestAsk?: string;
  exitPrice?: string;
  exitBestBid?: string;
  exitFeeType?: EducationFeeType;
}

interface EducationFillFees {
  tradeFeeDollars: string;
  roundingFeeDollars: string;
  totalFeeDollars: string;
  selectedFeeType: EducationFeeType;
  effectiveFeeType: EducationFeeType;
  /** Null means no relevant hypothetical quote was supplied. */
  crossesQuote: boolean | null;
}

export type EducationCalculatorResult =
  | { ok: false; errors: string[] }
  | {
      ok: true;
      entry: EducationFillFees & { rawCostDollars: string; totalCostDollars: string };
      settlement: {
        payoutIfWinsDollars: string;
        payoutIfLosesDollars: string;
        profitIfWinsDollars: string;
        maxLossDollars: string;
        /** Minimum mathematical win probability, displayed rounded up to 4dp. */
        breakEvenPercent: string;
        /** Null means a win has no positive net profit to offset the loss. */
        winsNeededToOffsetOneLoss: string | null;
      };
      risk: {
        bankrollDollars: string;
        capDollars: string;
        /** Illustrative arithmetic capacity only, not advice to use the amount. */
        maxQuantity: string;
        maxQuantityCostDollars: string;
        withinCap: boolean;
        positionRiskPercent: string;
      };
      spread: {
        bestBid: string;
        bestAsk: string;
        spreadDollars: string;
        spreadCostDollars: string;
      } | null;
      exit:
        | (EducationFillFees & {
            rawProceedsDollars: string;
            netProceedsDollars: string;
            profitDollars: string;
          })
        | null;
    };

const PRICE_SCALE = 10_000n; // dollars in ten-thousandths; legal ticks checked below
const QTY_SCALE = 100n; // quantity in hundredths of a contract
const MICRO = 1_000_000n; // one dollar
const PERCENT_SCALE = 10_000n; // fraction in basis points (e.g. 2.50% -> 250)
const FEE_RATE_BPS: Readonly<Record<EducationFeeType, bigint>> = {
  taker_7pct: 700n,
  maker_0pct: 0n,
  maker_1_75pct: 175n,
};
const feeTypes: readonly EducationFeeType[] = ["taker_7pct", "maker_0pct", "maker_1_75pct"];
const accountTypes: readonly EducationAccountType[] = ["direct", "non_direct"];
const grids: readonly EducationPriceGrid[] = ["whole_cent", "tapered"];

/** Parse fixed decimal strings directly, with a bounded whole-part length. */
function parseUnits(value: unknown, decimals: number): bigint | null {
  if (
    typeof value !== "string" ||
    value.length > 11 + decimals ||
    value.trim() !== value ||
    !new RegExp(`^(?:[0-9]{1,10}(?:\\.[0-9]{1,${decimals}})?|\\.[0-9]{1,${decimals}})$`).test(value)
  )
    return null;
  const [whole = "0", fraction = ""] = value.split(".");
  return (
    BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0")
  );
}

function isFeeType(value: unknown): value is EducationFeeType {
  return feeTypes.some((f) => f === value);
}
function optionalAbsent(value: unknown): boolean {
  return value === undefined || value === "";
}
function onGrid(price: bigint, grid: EducationPriceGrid): boolean {
  // Do not model $0 or $1 as tradeable fills. The two selected educational
  // grids are not a substitute for a real contract's market price_ranges.
  if (price <= 0n || price >= PRICE_SCALE) return false;
  const step = grid === "tapered" && (price <= 1_000n || price >= 9_000n) ? 10n : 100n;
  return price % step === 0n;
}
function ceilDiv(n: bigint, d: bigint): bigint {
  return (n + d - 1n) / d;
}
function formatFixed(n: bigint, decimals: number): string {
  const sign = n < 0n ? "-" : "";
  const positive = n < 0n ? -n : n;
  const scale = 10n ** BigInt(decimals);
  return `${sign}${positive / scale}.${(positive % scale).toString().padStart(decimals, "0")}`;
}
function dollars(n: bigint): string {
  return formatFixed(n, 6);
}
function percent(n: bigint, d: bigint): string {
  // This is display-only upward rounding; all cost/cap decisions use exact integers.
  return formatFixed(ceilDiv(n * 100n * PERCENT_SCALE, d), 4);
}
function alignment(account: EducationAccountType): bigint {
  return account === "direct" ? 100n : 10_000n;
}
function selection(chosen: EducationFeeType, crossesQuote: boolean | null): EducationFeeType {
  return crossesQuote === true ? "taker_7pct" : chosen;
}

/**
 * p is in 1/10000 dollar and q in 1/100 contract, so p*q is exactly
 * microdollars. Formula: r * C * P * (1-P), converted to microdollars
 * with r in basis points and rounded upward once to the nearest microdollar.
 */
function tradeFee(p: bigint, q: bigint, feeType: EducationFeeType): bigint {
  return ceilDiv(FEE_RATE_BPS[feeType] * q * p * (PRICE_SCALE - p), PRICE_SCALE * PERCENT_SCALE);
}
function buy(p: bigint, q: bigint, feeType: EducationFeeType, account: EducationAccountType) {
  const raw = p * q,
    fee = tradeFee(p, q, feeType),
    grid = alignment(account);
  const total = ceilDiv(raw + fee, grid) * grid;
  return { raw, fee, total, rounding: total - raw - fee };
}
function sell(p: bigint, q: bigint, feeType: EducationFeeType, account: EducationAccountType) {
  const raw = p * q,
    fee = tradeFee(p, q, feeType),
    grid = alignment(account);
  // For this bounded hypothetical fee model raw - fee >= 0. Be explicit
  // about signed floor rather than relying on BigInt's truncation for negatives.
  const change = raw - fee;
  const net = (change >= 0n ? change / grid : -ceilDiv(-change, grid)) * grid;
  return { raw, fee, net, rounding: change - net };
}
function fillFees(
  rawFee: bigint,
  rounding: bigint,
  chosen: EducationFeeType,
  effective: EducationFeeType,
  crossesQuote: boolean | null,
): EducationFillFees {
  return {
    tradeFeeDollars: dollars(rawFee),
    roundingFeeDollars: dollars(rounding),
    totalFeeDollars: dollars(rawFee + rounding),
    selectedFeeType: chosen,
    effectiveFeeType: effective,
    crossesQuote,
  };
}

/** Exact monotone capacity under an illustrative cap and the chosen grid. */
function maximumQuantity(
  p: bigint,
  cap: bigint,
  fee: EducationFeeType,
  account: EducationAccountType,
  fractional: boolean,
): bigint {
  const step = fractional ? 1n : QTY_SCALE;
  // Raw cost is a lower bound on all-in cost. This upper bound is exact
  // integer arithmetic, not floating estimation or an arbitrary iteration cap.
  let lo = 0n,
    hi = cap / (p * step);
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    if (buy(p, mid * step, fee, account).total <= cap) lo = mid;
    else hi = mid - 1n;
  }
  return lo * step;
}

export function calculateEducationPosition(
  input: EducationCalculatorInput,
): EducationCalculatorResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { ok: false, errors: ["Enter hypothetical position details."] };
  const quantity = parseUnits(input.quantity, 2);
  if (quantity === null || quantity <= 0n)
    errors.push("Quantity must be positive, with at most two decimal places.");
  else if (input.fractional === false && quantity % QTY_SCALE !== 0n)
    errors.push("Whole-contract mode requires a whole number of contracts.");
  const bankroll = parseUnits(input.bankroll, 4);
  if (bankroll === null || bankroll <= 0n)
    errors.push("Hypothetical bankroll must be positive, with at most four decimal places.");
  const risk = parseUnits(input.riskPercent, 2);
  if (risk === null || risk > 10_000n)
    errors.push("Risk cap percent must be between 0 and 100, with at most two decimal places.");
  if (!isFeeType(input.feeType)) errors.push("Select a hypothetical entry fee model.");
  if (!accountTypes.some((a) => a === input.accountType))
    errors.push("Select a balance precision.");
  if (!grids.some((g) => g === input.priceGrid)) errors.push("Select an illustrative price grid.");
  if (typeof input.fractional !== "boolean")
    errors.push("Select whole or fractional contract mode.");
  if (input.exitFeeType !== undefined && !isFeeType(input.exitFeeType))
    errors.push("Select a hypothetical exit fee model.");
  const readPrice = (value: unknown, label: string, required = false): bigint | null => {
    if (!required && optionalAbsent(value)) return null;
    const p = parseUnits(value, 4);
    if (p === null || !onGrid(p, input.priceGrid)) {
      errors.push(`${label} must be above $0, below $1, and on the selected price grid.`);
      return null;
    }
    return p;
  };
  const entryPrice = readPrice(input.entryPrice, "Entry price", true);
  const bestBid = readPrice(input.bestBid, "Best bid");
  const bestAsk = readPrice(input.bestAsk, "Best ask");
  const exitPrice = readPrice(input.exitPrice, "Exit price");
  const exitBestBid = readPrice(input.exitBestBid, "Exit best bid");
  if (bestBid !== null && bestAsk !== null && bestBid > bestAsk)
    errors.push("Best bid cannot exceed best ask.");
  if (exitBestBid !== null && exitPrice === null && optionalAbsent(input.exitPrice))
    errors.push("Enter an illustrative exit price to use an exit bid.");
  if (
    errors.length ||
    quantity === null ||
    bankroll === null ||
    risk === null ||
    entryPrice === null
  )
    return { ok: false, errors };

  const crosses = bestAsk === null ? null : entryPrice >= bestAsk;
  const effective = selection(input.feeType, crosses);
  const entry = buy(entryPrice, quantity, effective, input.accountType);
  const payout = (quantity * MICRO) / QTY_SCALE;
  const profit = payout - entry.total;
  const bankrollMicro = bankroll * (MICRO / PRICE_SCALE);
  // Cap is a budget, not a fill. Floor to whole microdollars so the capacity
  // is never larger than the user-entered exact hypothetical fraction.
  const cap = (bankrollMicro * risk) / PERCENT_SCALE;
  const maxQuantity = maximumQuantity(
    entryPrice,
    cap,
    effective,
    input.accountType,
    input.fractional,
  );
  const maxCost = buy(entryPrice, maxQuantity, effective, input.accountType).total;
  let exit: Extract<EducationCalculatorResult, { ok: true }>["exit"] = null;
  if (exitPrice !== null) {
    const selectedExit = input.exitFeeType ?? input.feeType;
    const exitCrosses = exitBestBid === null ? null : exitPrice <= exitBestBid;
    const effectiveExit = selection(selectedExit, exitCrosses);
    const e = sell(exitPrice, quantity, effectiveExit, input.accountType);
    exit = {
      rawProceedsDollars: dollars(e.raw),
      netProceedsDollars: dollars(e.net),
      profitDollars: dollars(e.net - entry.total),
      ...fillFees(e.fee, e.rounding, selectedExit, effectiveExit, exitCrosses),
    };
  }
  return {
    ok: true,
    entry: {
      rawCostDollars: dollars(entry.raw),
      totalCostDollars: dollars(entry.total),
      ...fillFees(entry.fee, entry.rounding, input.feeType, effective, crosses),
    },
    settlement: {
      payoutIfWinsDollars: dollars(payout),
      payoutIfLosesDollars: dollars(0n),
      profitIfWinsDollars: dollars(profit),
      maxLossDollars: dollars(entry.total),
      breakEvenPercent: percent(entry.total, payout),
      winsNeededToOffsetOneLoss: profit > 0n ? ceilDiv(entry.total, profit).toString() : null,
    },
    risk: {
      bankrollDollars: dollars(bankrollMicro),
      capDollars: dollars(cap),
      maxQuantity: formatFixed(maxQuantity, 2),
      maxQuantityCostDollars: dollars(maxCost),
      withinCap: entry.total <= cap,
      positionRiskPercent: percent(entry.total, bankrollMicro),
    },
    spread:
      bestBid !== null && bestAsk !== null
        ? {
            bestBid: dollars((bestBid * MICRO) / PRICE_SCALE),
            bestAsk: dollars((bestAsk * MICRO) / PRICE_SCALE),
            spreadDollars: dollars(((bestAsk - bestBid) * MICRO) / PRICE_SCALE),
            spreadCostDollars: dollars((bestAsk - bestBid) * quantity),
          }
        : null,
    exit,
  };
}
