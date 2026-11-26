import { describe, expect, it } from "vitest";
import { NO_GUARDS, forecast, type Guards } from "./forecast";
import type { MarketView } from "./types";
import { isEligibleTelegramSignal } from "./telegram.server";

const market = (asset = "BTC", mappingVerified = true, fetchedAt = Date.now()) => ({
  asset,
  mappingVerified,
  fetchedAt,
} as unknown as MarketView);

const guards = (overrides: Partial<Guards> = {}): Guards => ({
  ...NO_GUARDS,
  feeVerified: true,
  model: {
    id: "model-1",
    version: "validated-test",
    status: "current_production",
    validated: true,
    brier: 0.2,
    params: {} as never,
  },
  ...overrides,
});

const result = (overrides: Record<string, unknown> = {}) => ({
  signal: "ENTER YES",
  modelValidated: true,
  gate: null,
  inTargetWindow: true,
  quality: "HIGH",
  netEdge: 0.07,
  ...overrides,
} as unknown as ReturnType<typeof forecast>);

describe("Telegram alert safety gate", () => {
  it("allows only a fully validated, in-window crypto entry above the net-edge threshold", () => {
    expect(isEligibleTelegramSignal(market(), result(), guards())).toBe(true);
  });

  it("rejects unverified contract mappings", () => {
    expect(isEligibleTelegramSignal(market("BTC", false), result(), guards())).toBe(false);
  });

  it("rejects unvalidated or non-production models and unverified fees", () => {
    expect(isEligibleTelegramSignal(market(), result(), guards({ model: null }))).toBe(false);
    expect(isEligibleTelegramSignal(market(), result(), guards({ feeVerified: false }))).toBe(false);
    expect(isEligibleTelegramSignal(market(), result(), guards({
      model: { ...guards().model!, status: "experimental" },
    }))).toBe(false);
  });

  it("rejects preview/out-of-window, blocked, low-quality and sub-threshold results", () => {
    expect(isEligibleTelegramSignal(market(), result({ inTargetWindow: false }), guards())).toBe(false);
    expect(isEligibleTelegramSignal(market(), result({ gate: "window" }), guards())).toBe(false);
    expect(isEligibleTelegramSignal(market(), result({ quality: "LOW" }), guards())).toBe(false);
    expect(isEligibleTelegramSignal(market(), result({ netEdge: 0.0649 }), guards())).toBe(false);
  });

  it("rejects NO EDGE and commodity signals", () => {
    expect(isEligibleTelegramSignal(market(), result({ signal: "NO EDGE" }), guards())).toBe(false);
    expect(isEligibleTelegramSignal(market("GOLD"), result(), guards())).toBe(false);
  });

  it("rejects Kalshi quotes older than four seconds or timestamped in the future", () => {
    const observedAt = Date.now();
    expect(isEligibleTelegramSignal(market("BTC", true, observedAt - 3_999), result(), guards(), observedAt)).toBe(true);
    expect(isEligibleTelegramSignal(market("BTC", true, observedAt - 4_001), result(), guards(), observedAt)).toBe(false);
    expect(isEligibleTelegramSignal(market("BTC", true, observedAt + 1), result(), guards(), observedAt)).toBe(false);
  });
});
