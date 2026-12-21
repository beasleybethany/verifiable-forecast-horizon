import { describe, expect, it } from "vitest";
import {
  type ReplayEntry,
  type ReplayQuote,
  paperExitMarks,
  replayPaperExit,
  summarizePaperExit,
} from "./index";

const start = 1_800_000_000_000;
const closeMs = start + 900_000;
const ticker = "KXBTC15M-FIXTURE";
const entry: ReplayEntry = {
  id: "a",
  ticker,
  closeMs,
  enteredMs: start + 693_000,
  side: "yes",
  quantity: 1,
  entryCostUnits: 6500n,
  result: { ticker, closeMs, outcome: "no", finalized: true, official: true },
};
const quote = (markSeconds: number, changes: Partial<ReplayQuote> = {}): ReplayQuote => {
  const now = start + 1000 * markSeconds;
  return {
    ticker,
    closeMs,
    markSeconds,
    observedMs: now - 800,
    receivedMs: now - 600,
    yesBidUnits: 8500n,
    yesAskUnits: 8650n,
    yesBidSize: 5,
    noBidSize: 5,
    exitFeeUnits: 90n,
    feeQuantity: 1,
    feeSide: "yes",
    feeBidUnits: 8500n,
    probability: { pYesBps: 8200, availableMs: now - 300, validated: true },
    ...changes,
  };
};
const grid = () => paperExitMarks.map((mark) => quote(mark));

describe("causal paper exit", () => {
  it("compares three policies against identical complete paths with precise signed costs", () => {
    const row = replayPaperExit(entry, grid().reverse());
    expect(row).toMatchObject({
      status: "COMPLETE",
      expected: 5,
      usable: 5,
      hold: -6500n,
      comparison: {
        tail: { net: -6500n, exitMark: null },
        ev: { net: 1910n, exitMark: 720 },
        buffered: { net: 1910n, exitMark: 855 },
      },
    });
  });

  it("recognizes an explicit tail trigger, not a winning settlement", () => {
    const row = replayPaperExit(entry, [
      quote(720, { yesBidUnits: 9500n, yesAskUnits: 9600n, feeBidUnits: 9500n, exitFeeUnits: 34n }),
      ...grid().slice(1),
    ]);
    expect(row.comparison?.tail).toEqual({ net: 2966n, exitMark: 720 });
    expect(row.hold).toBe(-6500n);
  });

  it("applies the NO bid and the NO probability instead of either YES price", () => {
    const noGrid = paperExitMarks.map((m) =>
      quote(m, {
        yesBidUnits: 1400n,
        yesAskUnits: 1500n,
        feeSide: "no",
        probability: { pYesBps: 1800, availableMs: start + m * 1000, validated: true },
      }),
    );
    const row = replayPaperExit({ ...entry, side: "no" }, noGrid);
    expect(row.comparison?.ev.net).toBe(1910n);
    expect(row.hold).toBe(3500n);
  });

  it.each([
    ["MISSING", []],
    ["DUPLICATE", [quote(720), quote(720)]],
    ["STALE_OR_NONCAUSAL_QUOTE", [quote(720, { observedMs: start + 713_999 })]],
    ["STALE_OR_NONCAUSAL_QUOTE", [quote(720, { receivedMs: start + 720_001 })]],
    ["NO_TWO_SIDED_BOOK", [quote(720, { yesAskUnits: 0n })]],
    ["INSUFFICIENT_DEPTH", [quote(720, { yesBidSize: 0 })]],
    ["NO_MATCHING_FEE_ESTIMATE", [quote(720, { feeBidUnits: 8600n })]],
    ["NO_CAUSAL_VALIDATED_PROBABILITY", [quote(720, { probability: null })]],
    [
      "NO_CAUSAL_VALIDATED_PROBABILITY",
      [
        quote(720, {
          probability: {
            pYesBps: 8200,
            availableMs: start + 720_001,
            validated: true,
          },
        }),
      ],
    ],
    ["MISSING", [quote(720, { ticker: "OTHER" })]],
  ] as Array<[string, ReplayQuote[]]>)("does not rank a path with %s", (reason, first) => {
    const row = replayPaperExit(entry, [...first, ...grid().slice(1)]);
    expect(row).toMatchObject({
      status: "PARTIAL",
      expected: 5,
      usable: 4,
      comparison: null,
      hold: -6500n,
    });
    expect(row.issues).toContain("720:" + reason);
  });

  it("does not invent missing quotes or treat wrong-window settlement as final", () => {
    expect(replayPaperExit(entry, [])).toMatchObject({
      status: "UNSCORABLE",
      expected: 5,
      usable: 0,
    });
    expect(
      replayPaperExit({ ...entry, result: { ...entry.result!, closeMs: closeMs - 1 } }, grid()),
    ).toMatchObject({ status: "PENDING", hold: null, comparison: null });
  });

  it("keeps incomplete settled results visible and groups same-close entries together", () => {
    const first = replayPaperExit(entry, grid());
    const second = replayPaperExit({ ...entry, id: "b" }, grid());
    const partial = replayPaperExit({ ...entry, id: "c" }, grid().slice(1));
    const result = summarizePaperExit([first, second, partial]);
    expect(result).toMatchObject({
      complete: 2,
      partial: 1,
      pairedHoldUnits: -13000n,
      fullSettledHoldUnits: -19500n,
      unpairedHoldUnits: -6500n,
    });
    expect(result.policies[1]).toMatchObject({ exits: 2, delta: 16820n, windowCount: 1 });
    expect(summarizePaperExit([partial]).policies[0]?.net).toBeNull();
    expect(() => summarizePaperExit([first, first])).toThrow("Duplicate entry ID");
  });
});
