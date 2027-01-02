import { describe, expect, it } from "vitest";
import {
  calculateEducationPosition,
  type EducationCalculatorInput,
  type EducationFeeType,
  type EducationAccountType,
} from "./education-calculator";

const base: EducationCalculatorInput = {
  quantity: "1",
  entryPrice: "0.50",
  bankroll: "100",
  riskPercent: "2.50",
  feeType: "taker_7pct",
  accountType: "direct",
  priceGrid: "whole_cent",
  fractional: false,
};
function calc(changes: Partial<EducationCalculatorInput> = {}) {
  return calculateEducationPosition({ ...base, ...changes });
}
function good(changes: Partial<EducationCalculatorInput> = {}) {
  const result = calc(changes);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result;
}

describe("illustrative single-fill fee rounding", () => {
  it("uses the standard general-taker model and direct balance precision rather than whole-cent stored fee logic", () => {
    const r = good();
    expect(r.entry).toEqual({
      rawCostDollars: "0.500000",
      tradeFeeDollars: "0.017500",
      roundingFeeDollars: "0.000000",
      totalFeeDollars: "0.017500",
      totalCostDollars: "0.517500",
      selectedFeeType: "taker_7pct",
      effectiveFeeType: "taker_7pct",
      crossesQuote: null,
    });
    expect(r.settlement).toEqual({
      payoutIfWinsDollars: "1.000000",
      payoutIfLosesDollars: "0.000000",
      profitIfWinsDollars: "0.482500",
      maxLossDollars: "0.517500",
      breakEvenPercent: "51.7500",
      winsNeededToOffsetOneLoss: "2",
    });
    expect(r.risk).toEqual({
      bankrollDollars: "100.000000",
      capDollars: "2.500000",
      maxQuantity: "4.00",
      maxQuantityCostDollars: "2.070000",
      withinCap: true,
      positionRiskPercent: "0.5175",
    });
    expect(r.spread).toBeNull();
    expect(r.exit).toBeNull();
  });

  it("reproduces the official non-direct $0.055 buy example exactly", () => {
    const r = good({ entryPrice: "0.055", priceGrid: "tapered", accountType: "non_direct" });
    expect(r.entry).toMatchObject({
      rawCostDollars: "0.055000",
      tradeFeeDollars: "0.003639",
      roundingFeeDollars: "0.001361",
      totalFeeDollars: "0.005000",
      totalCostDollars: "0.060000",
    });
  });
  it("uses centicent alignment on the same direct fill", () => {
    expect(good({ entryPrice: "0.055", priceGrid: "tapered" }).entry).toMatchObject({
      tradeFeeDollars: "0.003639",
      roundingFeeDollars: "0.000061",
      totalFeeDollars: "0.003700",
      totalCostDollars: "0.058700",
    });
  });
  it("preserves illustrative standard maker 0% or 1.75% independently", () => {
    expect(good({ feeType: "maker_0pct" }).entry).toMatchObject({
      tradeFeeDollars: "0.000000",
      totalCostDollars: "0.500000",
    });
    expect(good({ feeType: "maker_1_75pct" }).entry).toMatchObject({
      tradeFeeDollars: "0.004375",
      roundingFeeDollars: "0.000025",
      totalFeeDollars: "0.004400",
      totalCostDollars: "0.504400",
    });
  });
  it("models a crossing maker-selected buy as taker and explicitly flags it", () => {
    const r = good({
      quantity: "1.55",
      fractional: true,
      entryPrice: "0.50",
      bestBid: "0.48",
      bestAsk: "0.50",
      feeType: "maker_0pct",
    });
    expect(r.entry).toMatchObject({
      selectedFeeType: "maker_0pct",
      effectiveFeeType: "taker_7pct",
      crossesQuote: true,
      rawCostDollars: "0.775000",
      tradeFeeDollars: "0.027125",
      roundingFeeDollars: "0.000075",
      totalCostDollars: "0.802200",
    });
    expect(r.spread).toEqual({
      bestBid: "0.480000",
      bestAsk: "0.500000",
      spreadDollars: "0.020000",
      spreadCostDollars: "0.031000",
    });
    expect(
      good({ entryPrice: "0.49", bestAsk: "0.50", feeType: "maker_0pct" }).entry,
    ).toMatchObject({ effectiveFeeType: "maker_0pct", crossesQuote: false });
  });
  it("rounds down exit proceeds, flags sell crossing, and shows net P/L after both fills", () => {
    const r = good({
      accountType: "non_direct",
      exitPrice: "0.60",
      exitBestBid: "0.61",
      exitFeeType: "maker_0pct",
    });
    expect(r.entry.totalCostDollars).toBe("0.520000");
    expect(r.exit).toEqual({
      rawProceedsDollars: "0.600000",
      tradeFeeDollars: "0.016800",
      roundingFeeDollars: "0.003200",
      totalFeeDollars: "0.020000",
      netProceedsDollars: "0.580000",
      profitDollars: "0.060000",
      selectedFeeType: "maker_0pct",
      effectiveFeeType: "taker_7pct",
      crossesQuote: true,
    });
    expect(good({ exitPrice: "0.60" }).exit).toMatchObject({
      netProceedsDollars: "0.583200",
      profitDollars: "0.065700",
      crossesQuote: null,
    });
    expect(
      good({ exitPrice: "0.60", exitBestBid: "0.59", exitFeeType: "maker_0pct" }).exit,
    ).toMatchObject({ effectiveFeeType: "maker_0pct", crossesQuote: false });
  });
  it("charges rounding even on a nominally zero-maker-fee tiny fractional fill", () => {
    const r = good({
      quantity: ".01",
      fractional: true,
      entryPrice: "0.001",
      priceGrid: "tapered",
      feeType: "maker_0pct",
      exitPrice: "0.001",
    });
    expect(r.entry).toMatchObject({
      rawCostDollars: "0.000010",
      tradeFeeDollars: "0.000000",
      roundingFeeDollars: "0.000090",
      totalCostDollars: "0.000100",
    });
    expect(r.exit).toMatchObject({
      rawProceedsDollars: "0.000010",
      tradeFeeDollars: "0.000000",
      roundingFeeDollars: "0.000010",
      netProceedsDollars: "0.000000",
      profitDollars: "-0.000100",
    });
    expect(r.settlement).toMatchObject({
      payoutIfWinsDollars: "0.010000",
      profitIfWinsDollars: "0.009900",
      breakEvenPercent: "1.0000",
      winsNeededToOffsetOneLoss: "1",
    });
  });
  it("labels no profitable settlement win and null offset count when precision consumes the payout", () => {
    const r = good({
      quantity: ".01",
      fractional: true,
      entryPrice: "0.001",
      priceGrid: "tapered",
      feeType: "maker_0pct",
      accountType: "non_direct",
    });
    expect(r.settlement).toMatchObject({
      payoutIfWinsDollars: "0.010000",
      profitIfWinsDollars: "0.000000",
      maxLossDollars: "0.010000",
      breakEvenPercent: "100.0000",
      winsNeededToOffsetOneLoss: null,
    });
  });
  it("retains six-decimal trade rounding and upward-rounded display of break-even probability", () => {
    const r = good({ quantity: "0.15", fractional: true, entryPrice: "0.40" });
    expect(r.entry).toMatchObject({
      rawCostDollars: "0.060000",
      tradeFeeDollars: "0.002520",
      roundingFeeDollars: "0.000080",
      totalCostDollars: "0.062600",
    });
    expect(r.settlement.breakEvenPercent).toBe("41.7334");
  });
});

describe("hypothetical cap arithmetic", () => {
  it("does not exceed an exact cap even just below an account alignment boundary", () => {
    const whole = good({ bankroll: "0.4999", riskPercent: "100", feeType: "maker_0pct" });
    expect(whole.risk).toMatchObject({
      maxQuantity: "0.00",
      maxQuantityCostDollars: "0.000000",
      withinCap: false,
    });
    const fractional = good({
      bankroll: "0.4999",
      riskPercent: "100",
      feeType: "maker_0pct",
      fractional: true,
    });
    expect(fractional.risk).toMatchObject({
      maxQuantity: "0.99",
      maxQuantityCostDollars: "0.495000",
    });
    expect(good({ bankroll: "0.5", riskPercent: "100", feeType: "maker_0pct" }).risk).toMatchObject(
      { maxQuantity: "1.00", maxQuantityCostDollars: "0.500000", withinCap: true },
    );
  });
  it("capacity changes when the account precision makes an otherwise identical fill exceed cap", () => {
    const args = {
      entryPrice: "0.055",
      priceGrid: "tapered" as const,
      bankroll: "0.0587",
      riskPercent: "100",
    };
    expect(good(args).risk).toMatchObject({
      capDollars: "0.058700",
      maxQuantity: "1.00",
      withinCap: true,
    });
    expect(good({ ...args, accountType: "non_direct" }).risk).toMatchObject({
      capDollars: "0.058700",
      maxQuantity: "0.00",
      withinCap: false,
    });
  });
  it("floors a sub-micro cap and supports zero cap without suggesting a fill", () => {
    expect(good({ bankroll: "0.0001", riskPercent: "0.01" }).risk).toMatchObject({
      capDollars: "0.000000",
      maxQuantity: "0.00",
      withinCap: false,
    });
    expect(good({ riskPercent: "0" }).risk).toMatchObject({
      capDollars: "0.000000",
      maxQuantity: "0.00",
      withinCap: false,
    });
  });
  it("handles very large illustrative values without floating point arithmetic or a linear capacity search", () => {
    const r = good({
      bankroll: "9999999999.9999",
      quantity: "9999999999.99",
      fractional: true,
      entryPrice: "0.001",
      priceGrid: "tapered",
      riskPercent: "99.99",
    });
    expect(r.entry.rawCostDollars).toBe("9999999.999990");
    expect(r.settlement.payoutIfWinsDollars).toBe("9999999999.990000");
    expect(r.risk.maxQuantity).toMatch(/^\d+\.\d{2}$/);
  });
  it("maximal capacity agrees with an independent integer brute force across 72 small-cap combinations", () => {
    const centi = (s: string) => BigInt(s.replace(".", ""));
    const micros = (s: string) => BigInt(s.replace(".", ""));
    const feeRatio: Record<EducationFeeType, [bigint, bigint]> = {
      taker_7pct: [7n, 100n],
      maker_0pct: [0n, 1n],
      maker_1_75pct: [7n, 400n],
    };
    const refCost = (
      p: bigint,
      q: bigint,
      fee: EducationFeeType,
      account: EducationAccountType,
    ) => {
      // Independent rational numerator; p in 1/10000 and q in 1/100.
      const [rateN, rateD] = feeRatio[fee];
      const n = rateN * q * p * (10_000n - p),
        d = rateD * 10_000n;
      const feeMicro = n / d + (n % d === 0n ? 0n : 1n);
      const raw = p * q + feeMicro,
        unit = account === "direct" ? 100n : 10_000n;
      return raw + ((unit - (raw % unit)) % unit);
    };
    const fees: EducationFeeType[] = ["taker_7pct", "maker_0pct", "maker_1_75pct"];
    const accounts: EducationAccountType[] = ["direct", "non_direct"];
    for (const price of ["0.0100", "0.0550", "0.1000", "0.5000", "0.9050", "0.9990"])
      for (const fee of fees)
        for (const account of accounts)
          for (const fractional of [false, true]) {
            const result = good({
              bankroll: "1.0000",
              riskPercent: "25.00",
              entryPrice: price,
              priceGrid: "tapered",
              fractional,
              feeType: fee,
              accountType: account,
            });
            const cap = 250_000n,
              p = centi(price),
              step = fractional ? 1n : 100n;
            let expected = 0n;
            while (refCost(p, expected + step, fee, account) <= cap) expected += step;
            expect(centi(result.risk.maxQuantity), `${price}/${fee}/${account}/${fractional}`).toBe(
              expected,
            );
            expect(micros(result.risk.maxQuantityCostDollars)).toBe(
              refCost(p, expected, fee, account),
            );
            expect(refCost(p, expected + step, fee, account)).toBeGreaterThan(cap);
          }
  });
});

describe("strict illustrative input validation", () => {
  it.each(["0.001", "0.099", "0.100", "0.110", "0.890", "0.900", "0.901", "0.999"])(
    "accepts valid tapered grid point %s",
    (entryPrice) => {
      expect(calc({ entryPrice, priceGrid: "tapered" }).ok).toBe(true);
    },
  );
  it.each(["0.000", "1.000", "0.0001", "0.0999", "0.105", "0.895", "0.9001"])(
    "rejects illegal tapered fill %s",
    (entryPrice) => {
      expect(calc({ entryPrice, priceGrid: "tapered" }).ok).toBe(false);
    },
  );
  it.each([
    "0",
    "1",
    "0.001",
    "0.555",
    "0.905",
    "-0.1",
    "1e-1",
    "NaN",
    "Infinity",
    " 0.50",
    "0.50 ",
    "0.50\n",
    "+0.50",
    "0.50000",
    "",
  ])("rejects illegal whole-cent price %s", (entryPrice) => {
    expect(calc({ entryPrice }).ok).toBe(false);
  });
  it.each(["0", "-1", ".001", "1e2", "NaN", "1.01", "1.001", " 1", "10000000000"])(
    "rejects invalid quantity in whole mode %s",
    (quantity) => {
      expect(calc({ quantity }).ok).toBe(false);
    },
  );
  it.each(["0", "-50", "NaN", "1e3", "1.00001", " 1"])(
    "rejects invalid hypothetical bankroll %s",
    (bankroll) => {
      expect(calc({ bankroll }).ok).toBe(false);
    },
  );
  it.each(["-1", "100.01", "1000", "2.001", "2%", "NaN", "1e1", ""])(
    "rejects invalid risk cap percent %s",
    (riskPercent) => {
      expect(calc({ riskPercent }).ok).toBe(false);
    },
  );
  it("rejects crossed bid and ask, invalid quote/exit ticks, and orphaned exit bid", () => {
    expect(calc({ bestBid: "0.51", bestAsk: "0.50" }).ok).toBe(false);
    expect(calc({ bestBid: "0.505" }).ok).toBe(false);
    expect(calc({ exitPrice: "0.505" }).ok).toBe(false);
    expect(calc({ exitBestBid: "0.50" }).ok).toBe(false);
    expect(calc({ exitPrice: "0.50", exitBestBid: "0.505" }).ok).toBe(false);
  });
  it("treats optional blank fields as omissions and allows ordinary leading-dot decimal input", () => {
    expect(
      good({ entryPrice: ".50", bestAsk: "", bestBid: "", exitPrice: "", exitBestBid: "" }).exit,
    ).toBeNull();
    expect(good({ quantity: "1.00", fractional: false }).entry.totalCostDollars).toBe("0.517500");
  });
  it("does not throw or accept invalid runtime types/enums", () => {
    for (const malformed of [
      null,
      [],
      {} as EducationCalculatorInput,
      { ...base, entryPrice: 0.5 },
      { ...base, fractional: "true" },
      { ...base, feeType: "maker" },
      { ...base, accountType: "other" },
      { ...base, priceGrid: "other" },
      { ...base, exitFeeType: "other" },
      { ...base, bestAsk: null },
    ]) {
      const result = calculateEducationPosition(malformed as EducationCalculatorInput);
      expect(result.ok).toBe(false);
    }
  });
});
