import { evaluateForecastPair } from "./forecast-pair";
import { FEATURE_NAMES, FEATURE_VERSION } from "./features";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MARKS, NO_GUARDS, dueMark, dueMarksForCapture, ev, feeFor, forecast, hasFreshMarketQuote, kalshiTakerFee, verifyRules, type Guards, type LiveInput, type MarketInput } from "./forecast";
import type { Bar } from "./features";

const now = Date.UTC(2026, 10, 17, 14, 26, 0); // 4:00 left in a 14:15–14:30 window
const market: MarketInput = {
  ticker: "KXBTC15M-26NOV170930-30",
  windowStart: Date.UTC(2026, 10, 17, 14, 15),
  windowEnd: Date.UTC(2026, 10, 17, 14, 30),
  reference: 65000,
  yesAsk: 0.3,
  noAsk: 0.71,
  yesDirection: "UP",
  mappingVerified: true,
};
const bars: Bar[] = Array.from({ length: 120 }, (_, i) => {
  const c = 65000 * (1 + 0.0004 * Math.sin(i));
  return { t: now - (120 - i) * 60000, o: c, h: c * 1.0002, l: c * 0.9998, c, v: 10 + (i % 5) };
});
const live: LiveInput = {
  healthy: true, median: 65000, feedsLive: 3, spreadPct: 0.01,
  feedList: [
    { name: "coinbase", ageSec: 0.5, critical: true },
    { name: "kraken", ageSec: 0.8, critical: true },
    { name: "bitstamp", ageSec: 1.1, critical: false },
  ],
  bars,
};
// Neutral validated model (all weights 0) so P(UP) = 0.5 and only the gates decide the call.
const D = FEATURE_NAMES.length;
const guards: Guards = {
  ...NO_GUARDS, feeVerified: true, modelNote: "test",
  model: { id: "m1", version: "test", status: "current_production", validated: true, brier: 0.24,
    params: { featureVersion: FEATURE_VERSION, featureNames: [...FEATURE_NAMES], mean: Array(D).fill(0), std: Array(D).fill(1), w: Array(D).fill(0), b: 0, iso: { x: [0, 1], y: [0, 1] }, regime: { sigma: [0, 1], vol30: [0, 1] } } },
};
const run = (o: Partial<Parameters<typeof forecast>[0]> = {}) => {
  const current = o.market === undefined ? market : o.market;
  const observedAt = o.now ?? now;
  const withEvidence = current && { ...current, feeEvidence: current.feeEvidence === undefined
    ? { ticker: current.ticker, eventTicker: "KXBTC15M-TEST", seriesTicker: "KXBTC15M", checkedAt: observedAt, windowEnd: current.windowEnd, schedule: "standard-quadratic" as const }
    : current.feeEvidence };
  return forecast({ config: DEFAULT_CONFIG, live, guards, now, ...o, market: withEvidence });
};

describe("forecast gates", () => {
  it("enters YES when net edge clears 5 points inside the 3–5 minute window", () => {
    const f = run();
    expect(f.inTargetWindow).toBe(true);
    expect(f.netEdge!).toBeGreaterThanOrEqual(0.05);
    expect(f.signal).toBe("ENTER YES");
  });
  it("gives no signal outside the 3–5 minute window unless preview mode is on", () => {
    const early = Date.UTC(2026, 10, 17, 14, 20, 0);
    expect(run({ now: early }).signal).toBe("NO SIGNAL");
    expect(run({ now: early, config: { ...DEFAULT_CONFIG, previewMode: true } }).signal).toBe("ENTER YES");
  });
  it("reports NO EDGE when net edge is below 5 points", () => {
    const f = run({ market: { ...market, yesAsk: 0.48, noAsk: 0.53 } });
    expect(f.netEdge!).toBeLessThan(0.05);
    expect(f.signal).toBe("NO EDGE");
  });
  it("gives no signal without a validated model, with stale feeds, or unverified rules", () => {
    expect(run({ guards: { ...guards, model: null } }).signal).toBe("NO SIGNAL");
    expect(run({ live: { ...live, healthy: false } }).signal).toBe("NO SIGNAL");
    expect(run({ market: { ...market, mappingVerified: false } }).signal).toBe("NO SIGNAL");
  });
  it("maps P(YES) through the verified YES direction instead of assuming YES = UP", () => {
    const up = run({ guards: { ...guards, model: null } });
    const down = run({ guards: { ...guards, model: null }, market: { ...market, yesDirection: "DOWN" } });
    expect(down.pYes).toBeCloseTo(1 - up.pYes!, 10);
  });
});

describe("costs", () => {
  it("charges Kalshi's taker fee ceil(0.07 × P × (1 − P)) per contract", () => {
    expect(kalshiTakerFee(0.5)).toBe(0.02);
    expect(kalshiTakerFee(0.1)).toBe(0.01);
    expect(kalshiTakerFee(1)).toBeNull();
  });
  it("ev is p − cost − fee − extra and null for non-finite inputs", () => {
    expect(ev(0.6, 0.5, 0.02, 0.01)).toBeCloseTo(0.07, 10);
    expect(ev(Number.NaN, 0.5, 0.02)).toBeNull();
  });
});

describe("market quote freshness", () => {
  it("accepts quotes no older than four seconds and rejects future timestamps", () => {
    const observedAt = now;
    expect(hasFreshMarketQuote(observedAt - 3999, observedAt)).toBe(true);
    expect(hasFreshMarketQuote(observedAt - 4001, observedAt)).toBe(false);
    expect(hasFreshMarketQuote(observedAt + 1, observedAt)).toBe(false);
  });
});

describe("checkpoints", () => {
  it("uses only the documented 3, 6, 9 and 12 minute checkpoints", () => {
    expect([...MARKS]).toEqual([3, 6, 9, 12]);
    const start = market.windowStart;
    for (const minute of MARKS) {
      const scheduledAt = start + minute * 60000;
      expect(dueMark(start, minute, scheduledAt - 1)).toBeNull();
      expect(dueMark(start, minute, scheduledAt)?.missed).toBe(false);
      expect(dueMark(start, minute, scheduledAt + 5000)?.missed).toBe(false);
      expect(dueMark(start, minute, scheduledAt + 5001)?.missed).toBe(true);
    }
  });

  it("classifies a failed evidence request as feed failure rather than a scheduler miss", () => {
    const start = market.windowStart;
    const scheduledAt = start + 3 * 60000;
    const startedOnTime = scheduledAt + 1000;
    const failedAt = scheduledAt + 9000;
    const failed = dueMarksForCapture(start, [3], startedOnTime, failedAt, 5000, false);
    expect(failed[0]?.missed).toBe(false);
  });
  it("keeps late scheduler starts and late successful evidence as missed checkpoints", () => {
    const start = market.windowStart;
    const scheduledAt = start + 3 * 60000;
    expect(dueMarksForCapture(start, [3], scheduledAt + 6000, scheduledAt + 7000, 5000, false)[0]?.missed).toBe(true);
    expect(dueMarksForCapture(start, [3], scheduledAt + 1000, scheduledAt + 6000, 5000, true)[0]?.missed).toBe(true);
  });

  it("does not reuse pre-mark evidence for a checkpoint that becomes due during collection", () => {
    const start = market.windowStart;
    const started = start + 3 * 60000 + 100;
    const captured = start + 5 * 60000 + 200;
    const marks = dueMarksForCapture(start, [3, 6], started, captured);
    expect(marks.map((mark) => mark.minute)).toEqual([3]);
    expect(marks[0]?.missed).toBe(true);
  });
});

describe("rules verification", () => {
  it("verifies YES = UP only for the official 'is at least … resolves to Yes' template", () => {
    const rules = "If the simple average of the sixty seconds of CF Benchmarks' BRTI before 9:30 AM EST is at least the simple average … then the market resolves to Yes.";
    expect(verifyRules({ ticker: "KXBTC15M-X", market_type: "binary", strike_type: "greater_or_equal", rules_primary: rules }, "KXBTC15M").yesDirection).toBe("UP");
    expect(verifyRules({ ticker: "KXETH15M-X", market_type: "binary", strike_type: "greater_or_equal", rules_primary: rules }, "KXBTC15M").yesDirection).toBeNull();
    expect(verifyRules({ ticker: "KXBTC15M-X", market_type: "binary", strike_type: "between", rules_primary: rules }, "KXBTC15M").yesDirection).toBeNull();
  });
});

describe("research rules v2", () => {
  it("requires at least 6.5 points of net edge", () => {
    expect(DEFAULT_CONFIG.minEdge).toBe(0.065);
    const f = run({ market: { ...market, yesAsk: 0.41, noAsk: 0.6 } }); // 0.5 − 0.41 − 0.02 − 0.01 = 6pp
    expect(f.netEdge!).toBeCloseTo(0.06, 10);
    expect(f.signal).toBe("NO EDGE");
  });
  it("treats 3:00–5:30 left as the only actionable window", () => {
    expect(run({ now: Date.UTC(2026, 10, 17, 14, 24, 40) }).signal).toBe("ENTER YES"); // 5:20 left
    expect(run({ now: Date.UTC(2026, 10, 17, 14, 24, 20) }).gate).toBe("window"); // 5:40 left
    expect(run({ now: Date.UTC(2026, 10, 17, 14, 27, 10) }).gate).toBe("window"); // 2:50 left
  });
  it("forces NO SIGNAL when a critical feed is older than 4 seconds", () => {
    const f = run({ live: { ...live, feedList: [{ name: "Coinbase", ageSec: 4.2, critical: true }, { name: "Kraken", ageSec: 0.5, critical: true }] } });
    expect(f.quality).toBe("LOW");
    expect(f.signal).toBe("NO SIGNAL");
    expect(f.gate).toBe("feed");
  });
  it("forces NO SIGNAL when a critical feed is absent from the feed list", () => {
    const f = run({ live: { ...live, feedsLive: 2, feedList: [{ name: "coinbase", ageSec: 0.2, critical: true }, { name: "bitstamp", ageSec: 0.5, critical: false }] } });
    expect(f.quality).toBe("LOW");
    expect(f.signal).toBe("NO SIGNAL");
    expect(f.gate).toBe("feed");
  });
  it("forces NO SIGNAL when critical feed age is invalid", () => {
    const f = run({ live: { ...live, feedList: [{ name: "coinbase", ageSec: 0.2, critical: true }, { name: "kraken", ageSec: Number.POSITIVE_INFINITY, critical: true }] } });
    expect(f.quality).toBe("LOW");
    expect(f.signal).toBe("NO SIGNAL");
    expect(f.gate).toBe("feed");
  });
});

describe("stored model integrity", () => {
  it.each([null, {}, { mean: [] }, { ...guards.model!.params, featureNames: [...FEATURE_NAMES].reverse() },
    { ...guards.model!.params, iso: null }, { ...guards.model!.params, regime: null }])("fails closed without false model metadata", (params) => {
    const f = run({ guards: { ...guards, model: { ...guards.model!, params: params as never } } });
    expect(f.signal).toBe("NO SIGNAL");
    expect(f.gate).toBe("validation");
    expect(f.modelVersion).toBe("baseline-gauss");
    expect(f.modelId).toBeNull();
    expect(f.modelValidated).toBe(false);
    expect(f.pUpCalibrated).toBeNull();
    expect(f.pUp).toBeNull();
    expect(f.pYes).toBeNull();
    expect(f.pUpBaseline).toBeNull();
    expect(f.netEdge).toBeNull();
    expect(f.side).toBeNull();
    expect(f.contrib).toBeNull();
    expect(f.regimeVol).toBeNull();
    expect(f.regimeLiq).toBeNull();
  });
  it.each([false, true])("suppresses every probability when the loader rejected a stored model (preview=%s)", (previewMode) => {
    const f = run({ guards: { ...guards, model: null, modelRejected: true }, config: { ...DEFAULT_CONFIG, previewMode } });
    expect(f.signal).toBe("NO SIGNAL");
    expect(f.gate).toBe("validation");
    expect(f.modelValidated).toBe(false);
    expect(f.pUp).toBeNull();
    expect(f.pYes).toBeNull();
    expect(f.pUpBaseline).toBeNull();
    expect(f.pUpCalibrated).toBeNull();
    expect(f.netEdge).toBeNull();
    expect(f.side).toBeNull();
  });
  it("still permits explicitly unvalidated baseline research when no stored model exists", () => {
    const f = run({ guards: { ...guards, model: null, modelRejected: false } });
    expect(f.pUp).not.toBeNull();
    expect(f.pUpCalibrated).toBeNull();
    expect(f.modelValidated).toBe(false);
    expect(f.signal).toBe("NO SIGNAL");
  });
  it("reports only a model actually scored", () => {
    const f = run();
    expect(f.modelId).toBe("m1");
    expect(f.modelValidated).toBe(true);
    expect(f.pUpCalibrated).toBe(0.5);
    expect(run({ market: null }).modelValidated).toBe(false);
  });
});

describe("unverified fees fail closed", () => {
  it("never substitutes a fee allowance", () => {
    expect(feeFor(0.3, false)).toBeNull();
    expect(feeFor(0.3, true)).toBe(kalshiTakerFee(0.3));
    for (const value of [null, NaN, Infinity, -0.1, 0, 1, 1.1]) {
      expect(feeFor(value, true)).toBeNull();
    }
  });
  it.each([false, true])("withholds fees, edges and signals in preview=%s", (previewMode) => {
    const result = run({ guards: { ...guards, feeVerified: false }, config: { ...DEFAULT_CONFIG, previewMode } });
    expect(result.signal).toBe("NO SIGNAL");
    expect(result.reason).toContain("fee schedule unverified");
    expect(result.feeSource).toBe("unavailable");
    expect(result.yesFee).toBeNull();
    expect(result.noFee).toBeNull();
    expect(result.edgeYes).toBeNull();
    expect(result.edgeNo).toBeNull();
    expect(result.netEdge).toBeNull();
    expect(result.side).toBeNull();
    expect(result.pUp).not.toBeNull();
  });
});

 it("blocks a series-verified guard without contract evidence", () => {
  const f = run({ market: { ...market, feeEvidence: null } });
  expect(f.signal).toBe("NO SIGNAL");
  expect(f.netEdge).toBeNull();
  expect(f.feeSource).toBe("unavailable");
});

const feeEvidenceAt = (checkedAt: number) => ({ ticker: market.ticker, eventTicker: "KXBTC15M-TEST", seriesTicker: "KXBTC15M", checkedAt, windowEnd: market.windowEnd, schedule: "standard-quadratic" as const });
describe("hypothetical forecast isolation", () => {
  it("does not turn preview window bypass into a notification signal", () => {
    const early = Date.UTC(2026, 10, 17, 14, 20, 0);
    const pair = evaluateForecastPair({ market: { ...market, fetchedAt: early, feeEvidence: feeEvidenceAt(early) }, live, guards, now: early }, true, null);
    expect(pair.display.signal).toBe("ENTER YES");
    expect(pair.canonical.signal).toBe("NO SIGNAL");
    expect(pair.canonical.gate).toBe("window");
  });
  it("does not allow a manual price to change the canonical forecast", () => {
    const args = { market: { ...market, feeEvidence: feeEvidenceAt(now), fetchedAt: now, yesAsk: 0.48, noAsk: 0.53 }, live, guards, now };
    const pair = evaluateForecastPair(args, false, 0.1);
    expect(pair.display.signal).toBe("ENTER YES");
    expect(pair.canonical.signal).toBe("NO EDGE");
    expect(pair.canonical).toEqual(evaluateForecastPair(args, false, null).canonical);
  });
  it("blocks stale quotes for both canonical and preview forecasts", () => {
    const pair = evaluateForecastPair({ market: { ...market, feeEvidence: feeEvidenceAt(now), fetchedAt: now - 4001 }, live, guards, now }, true, 0.1);
    expect(pair.display.signal).toBe("NO SIGNAL");
    expect(pair.canonical.signal).toBe("NO SIGNAL");
  });
});
