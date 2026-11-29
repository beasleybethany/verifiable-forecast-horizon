import { describe, expect, it } from "vitest";
import { NO_GUARDS, forecast, type Guards } from "./forecast";
import type { MarketView } from "./types";
import { formatTelegramAlertMessage, isEligibleTelegramSignal } from "./telegram.server";

const market = (asset = "BTC", mappingVerified = true, fetchedAt = Date.now()) => ({
  asset,
  mappingVerified,
  fetchedAt, ticker: "TEST-EVENT-MARKET", windowEnd: fetchedAt + 900_000,
  feeEvidence: { ticker: "TEST-EVENT-MARKET", eventTicker: "TEST-EVENT", seriesTicker: "TEST", checkedAt: fetchedAt, windowEnd: fetchedAt + 900_000, schedule: "standard-quadratic" },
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

describe("Telegram alert message formatter", () => {
  it("includes the contract, direction, edge, UTC timestamps, and paper-only disclaimer", () => {
    const marketView = { asset: "BTC", ticker: "KXBTC-TEST", windowEnd: Date.UTC(2026, 10, 27, 12, 15) };
    const observedAt = Date.UTC(2026, 10, 27, 12, 3);
    expect(formatTelegramAlertMessage(
      marketView as Pick<MarketView, "asset" | "ticker" | "windowEnd">,
      { signal: "ENTER YES", netEdge: 0.07 } as Pick<ReturnType<typeof forecast>, "signal" | "netEdge">,
      observedAt,
    )).toBe([
      "KALSHI RESEARCH SIGNAL — BTC",
      "KXBTC-TEST",
      "ENTER YES · net edge +7.0%",
      "Window closes: 2026-11-27T12:15:00.000Z",
      "Observed: 2026-11-27T12:03:00.000Z",
      "PAPER / RESEARCH ONLY — no order placed.",
    ].join("\n"));
  });

  it("marks a missing edge as unavailable rather than inventing a value", () => {
    expect(formatTelegramAlertMessage(
      { asset: "BTC", ticker: "KXBTC-TEST", windowEnd: 0 },
      { signal: "NO EDGE", netEdge: null } as Pick<ReturnType<typeof forecast>, "signal" | "netEdge">,
      0,
    )).toContain("NO EDGE · net edge unavailable");
  });
});
