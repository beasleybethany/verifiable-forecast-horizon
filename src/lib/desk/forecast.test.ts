import { FEATURE_NAMES, FEATURE_VERSION } from "./features";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MARKS, NO_GUARDS, dueMark, dueMarksForCapture, ev, forecast, hasFreshMarketQuote, kalshiTakerFee, verifyRules, type Guards, type LiveInput, type MarketInput } from "./forecast";
import type { Bar } from "./features";
import { evaluateForecastPair } from "./forecast-pair";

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
const run = (o: Partial<Parameters<typeof forecast>[0]> = {}) => forecast({ market, config: DEFAULT_CONFIG, live, guards, now, ...o });

describe("forecast gates", () => {
  it("enters YES when net edge clears the 6.5-point minimum inside the 3–5 minute window", () => {
    const f = run();
    expect(f.inTargetWindow).toBe(true);
    expect(f.netEdge!).toBeGreaterThanOrEqual(DEFAULT_CONFIG.minEdge);
    expect(f.signal).toBe("ENTER YES");
  });
  it("gives no signal outside the 3–5 minute window unless preview mode is on", () => {
    const early = Date.UTC(2026, 10, 17, 14, 20, 0);
    expect(run({ now: early }).signal).toBe("NO SIGNAL");
    expect(run({ now: early, config: { ...DEFAULT_CONFIG, previewMode: true } }).signal).toBe("ENTER YES");
  });
  it("reports NO EDGE when net edge is below the configured 6.5-point minimum", () => {
    const f = run({ market: { ...market, yesAsk: 0.48, noAsk: 0.53 } });
    expect(f.netEdge!).toBeLessThan(DEFAULT_CONFIG.minEdge);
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
  it("accepts exactly 6.5 points of net edge and rejects 6.4 points", () => {
    expect(DEFAULT_CONFIG.minEdge).toBe(0.065);
    const atThreshold = run({ market: { ...market, yesAsk: 0.405, noAsk: 0.6 } }); // 0.5 − 0.405 − 0.02 − 0.01 = 6.5pp
    expect(atThreshold.netEdge!).toBeCloseTo(0.065, 10);
    expect(atThreshold.signal).toBe("ENTER YES");

    const belowThreshold = run({ market: { ...market, yesAsk: 0.406, noAsk: 0.6 } }); // 0.5 − 0.406 − 0.02 − 0.01 = 6.4pp
    expect(belowThreshold.netEdge!).toBeCloseTo(0.064, 10);
    expect(belowThreshold.signal).toBe("NO EDGE");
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
  const valid = guards.model!.params;
  const malformed: [string, unknown][] = [
    ["null params", null],
    ["missing params", undefined],
    ["missing vectors", { featureVersion: FEATURE_VERSION }],
    ["wrong feature version", { ...valid, featureVersion: "obsolete" }],
    ["wrong feature order", { ...valid, featureNames: [...FEATURE_NAMES].reverse() }],
    ["short weights", { ...valid, w: valid.w.slice(1) }],
    ["extra weights", { ...valid, w: [...valid.w, 1] }],
    ["zero scale", { ...valid, std: [0, ...valid.std.slice(1)] }],
    ["nonfinite weights", { ...valid, w: [NaN, ...valid.w.slice(1)] }],
    ["missing intercept", { ...valid, b: undefined }],
    ["missing calibration", { ...valid, iso: undefined }],
    ["empty calibration", { ...valid, iso: { x: [], y: [] } }],
    ["invalid calibration", { ...valid, iso: { x: [0.2, 0.8], y: [0.5] } }],
    ["nonmonotonic calibration", { ...valid, iso: { x: [0.2, 0.8], y: [0.9, 0.1] } }],
    ["missing regime", { ...valid, regime: undefined }],
    ["invalid regime", { ...valid, regime: { sigma: [1, 0], vol30: [0, 1] } }],
  ];
  it.each(malformed)("fails closed for %s", (_label, params) => {
    const broken = { ...guards, model: { ...guards.model!, params: params as never } };
    for (const previewMode of [false, true]) {
      const result = run({ guards: broken, config: { ...DEFAULT_CONFIG, previewMode } });
      expect(result.signal).toBe("NO SIGNAL");
      expect(result.gate).toBe("validation");
      expect(result.modelValidated).toBe(false);
      expect(result.modelId).toBeNull();
      expect(result.pYes).toBeNull();
      expect(result.pUp).toBeNull();
      expect(result.pUpCalibrated).toBeNull();
      expect(result.pUpBaseline).toBeNull();
      expect(result.side).toBeNull();
      expect(result.netEdge).toBeNull();
      expect(result.regimeVol).toBeNull();
      expect(result.regimeLiq).toBeNull();
    }
  });
  it("reports validation metadata only for a model that was scored", () => {
    const result = run();
    expect(result.signal).toBe("ENTER YES");
    expect(result.pUpCalibrated).toBeCloseTo(0.5);
    expect(result.modelValidated).toBe(true);
    expect(result.modelId).toBe("m1");
    expect(run({ market: null }).modelValidated).toBe(false);
  });
  it.each([false, true])("withholds forecasts after the loader rejects a stored model (preview=%s)", (previewMode) => {
    const result = run({ guards: { ...guards, model: null, modelRejected: true }, config: { ...DEFAULT_CONFIG, previewMode } });
    expect(result.signal).toBe("NO SIGNAL");
    expect(result.gate).toBe("validation");
    expect(result.modelId).toBeNull();
    expect(result.pUp).toBeNull();
    expect(result.pYes).toBeNull();
    expect(result.pUpBaseline).toBeNull();
    expect(result.pUpCalibrated).toBeNull();
    expect(result.netEdge).toBeNull();
    expect(result.side).toBeNull();
  });
});

describe("hypothetical forecast isolation", () => {
  it("never turns preview window bypass into a canonical notification signal", () => {
    const early = Date.UTC(2026, 10, 17, 14, 20, 0);
    const pair = evaluateForecastPair({ market: { ...market, fetchedAt: early }, live, guards, now: early }, true, null);
    expect(pair.display.signal).toBe("ENTER YES");
    expect(pair.canonical.signal).toBe("NO SIGNAL");
    expect(pair.canonical.gate).toBe("window");
  });
  it("does not allow a manual price to change the canonical forecast", () => {
    const args = { market: { ...market, fetchedAt: now, yesAsk: 0.48, noAsk: 0.53 }, live, guards, now };
    const pair = evaluateForecastPair(args, false, 0.1);
    expect(pair.display.signal).toBe("ENTER YES");
    expect(pair.canonical.signal).toBe("NO EDGE");
    expect(pair.canonical).toEqual(evaluateForecastPair(args, false, null).canonical);
  });
  it.each([-4001, 1])("blocks invalid quote age %s for both forecasts", (offset) => {
    const pair = evaluateForecastPair({ market: { ...market, fetchedAt: now + offset }, live, guards, now }, true, 0.1);
    expect(pair.display.signal).toBe("NO SIGNAL");
    expect(pair.canonical.signal).toBe("NO SIGNAL");
  });
});

describe("verified fee eligibility", () => {
  it.each([false, true])("blocks entry with unverified fees (preview=%s)", (previewMode) => {
    const result = run({ guards: { ...guards, feeVerified: false }, config: { ...DEFAULT_CONFIG, previewMode } });
    expect(result.signal).toBe("NO SIGNAL");
    expect(result.gate).toBe("quotes");
    expect(result.feeSource).toBe("default allowance");
  });
  it("retains entry eligibility with verified fees", () => {
    expect(run().signal).toBe("ENTER YES");
  });
});

describe("price disagreement", () => {
  it.each([null, -1, NaN, 0.15, 0.5])("withholds both normal and preview forecasts for spread %s", (spreadPct) => {
    for (const previewMode of [false, true]) {
      const f = run({ live: { ...live, spreadPct }, config: { ...DEFAULT_CONFIG, previewMode } });
      expect(f.signal).toBe("NO SIGNAL");
      expect(f.pYes).toBeNull();
      expect(f.quality).toBe("LOW");
    }
  });
});

describe("exact official round integrity",()=>{
  it.each([
    {windowStart:market.windowStart-60000}, {windowEnd:market.windowEnd+1000},
    {windowStart:NaN}, {windowEnd:Infinity}, {yesDirection:"UNKNOWN"},
  ])("never estimates or signals from invalid round identity: %j",patch=>{
    const result=run({market:{...market,...patch} as MarketInput});
    expect(result.signal).toBe("NO SIGNAL");
    expect(result.pUp).toBeNull();
    expect(result.gate).toBe("rules");
  });
  it("does not forecast before the verified round opens",()=>{
    expect(run({now:market.windowStart-1}).pUp).toBeNull();
  });
  it("rejects nonpositive contract targets",()=>{
    expect(run({market:{...market,reference:0}}).gate).toBe("reference");
  });
});

describe("research candidate isolation", () => {
  it.each(["experimental", "rejected", "previous_production"])("never scores a %s candidate in a live or preview forecast", (status) => {
    const candidate = { ...guards.model!, status, validated: true, params: { ...guards.model!.params, b: 5 } };
    for (const previewMode of [false, true]) {
      const config = { ...DEFAULT_CONFIG, previewMode };
      const baseline = run({ guards: { ...guards, model: null }, config });
      const result = run({ guards: { ...guards, model: candidate }, config });
      expect(result).toEqual(baseline);
      expect(result.pUpBaseline).not.toBeNull();
      expect(result.pUpCalibrated).toBeNull();
      expect(result.modelId).toBeNull();
      expect(result.signal).toBe("NO SIGNAL");
    }
  });
  it("does not score an active model whose recorded validation flag is false", () => {
    const baseline = run({ guards: { ...guards, model: null } });
    expect(run({ guards: { ...guards, model: { ...guards.model!, validated: false } } })).toEqual(baseline);
  });
  it("produces the same early baseline estimate with an experimental candidate present", () => {
    const early = market.windowStart + 1000;
    const baseline = run({ now: early, guards: { ...guards, model: null } });
    const result = run({ now: early, guards: { ...guards, model: { ...guards.model!, status: "experimental" } } });
    expect(result).toEqual(baseline);
    expect(result.pUpBaseline).not.toBeNull();
    expect(result.signal).toBe("NO SIGNAL");
  });
});
