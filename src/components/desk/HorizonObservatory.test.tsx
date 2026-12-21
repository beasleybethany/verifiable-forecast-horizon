import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, forecast, NO_GUARDS } from "@/lib/desk/forecast";
import { HorizonObservatory } from "./HorizonObservatory";

afterEach(cleanup);

const now = Date.parse("2026-12-20T23:10:00Z");
const base = forecast({
  market: null, config: DEFAULT_CONFIG, guards: NO_GUARDS, now,
  live: { healthy: false, median: null, feedsLive: 0, spreadPct: null, bars: [] },
});
const market = {
  ticker: "TEST-EXAMPLE", reference: 100, windowEnd: now + 5 * 60_000, mappingVerified: true,
  yesDirection: "DOWN" as const, settlementIndex: "Test settlement index", status: "active",
};
const baseProps = {
  asset: "BTC", decimals: 2, market, now, quoteStatus: "Fresh", hasQuotedPrice: true, forecast: {
    ...base, signal: "ENTER NO", side: "NO", pYes: 0.37, modelValidated: true,
  },
  current: true, preview: false, blocker: "Kalshi is limiting quote requests.",
} satisfies ComponentProps<typeof HorizonObservatory>;

describe("the forecast summary", () => {
  it("keeps provider cooldown distinct from healthy exchange prices; hides the estimate and stale contract", () => {
    render(<HorizonObservatory {...baseProps} quoteStatus="Cooling down"
      spot={{ healthy: true, feedsLive: 3, feedsTotal: 3 }} />);
    expect(screen.getByRole("heading", { name: "No signal" })).toBeInTheDocument();
    expect(screen.getByText(baseProps.blocker)).toBeInTheDocument();
    expect(screen.getByText("Unavailable. That does not mean 50/50.")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("Cooling down")).toBeInTheDocument();
    expect(screen.queryByText("TEST-EXAMPLE")).not.toBeInTheDocument();
    expect(screen.queryByText("37.0%")).not.toBeInTheDocument();
  });

  it("shows the verified target, Central close and combined market direction only for a qualifying model signal", () => {
    render(<HorizonObservatory {...baseProps} />);
    expect(screen.getByRole("heading", { name: "Paper signal: NO (up)" })).toBeInTheDocument();
    expect(screen.getByText("$100.00")).toBeInTheDocument();
    expect(screen.getByText("5:15 PM")).toBeInTheDocument();
    const estimates = screen.getByLabelText("Estimated outcome probabilities");
    expect(within(estimates).getByText("37.0%")).toBeInTheDocument();
    expect(within(estimates).getByText("63.0%")).toBeInTheDocument();
  });

  it("does not call a quote fresh if the current contract has no asking price", () => {
    render(<HorizonObservatory {...baseProps} hasQuotedPrice={false}
      forecast={{ ...baseProps.forecast, signal: "NO SIGNAL", gate: "quotes" }} />);
    expect(screen.getByText("No price offered")).toBeInTheDocument();
    expect(screen.getByText("$100.00")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "No signal" })).toBeInTheDocument();
  });

  it("keeps an unvalidated estimate separate from a decision", () => {
    render(<HorizonObservatory {...baseProps} forecast={{ ...baseProps.forecast, modelValidated: false }} />);
    expect(screen.getByRole("heading", { name: "No signal" })).toBeInTheDocument();
    expect(screen.getByText("37.0%")).toBeInTheDocument();
    expect(screen.getByText("Unvalidated estimate. Not a signal.")).toBeInTheDocument();
  });

  it.each([
    { mappingVerified: false }, { status: "closed" }, { windowEnd: now },
    { windowEnd: NaN }, { yesDirection: null },
  ])("never uses contract metadata or probabilities for %o", patch => {
    render(<HorizonObservatory {...baseProps} market={{ ...market, ...patch }} />);
    expect(screen.getByRole("heading", { name: "No signal" })).toBeInTheDocument();
    expect(screen.queryByText("$100.00")).not.toBeInTheDocument();
    expect(screen.queryByText("37.0%")).not.toBeInTheDocument();
  });

  it("never presents preview inputs as a current estimate", () => {
    render(<HorizonObservatory {...baseProps} preview />);
    expect(screen.getByRole("heading", { name: "No signal" })).toBeInTheDocument();
    expect(screen.queryByText("37.0%")).not.toBeInTheDocument();
  });
});

it("keeps observational assets market-only even if supplied a qualifying crypto-shaped estimate", () => {
  render(<HorizonObservatory {...baseProps} marketOnly />);
  expect(screen.getByRole("heading", { name: "Market data only" })).toBeVisible();
  expect(screen.getByText("$100.00")).toBeVisible();
  expect(screen.queryByText("37.0%")).not.toBeInTheDocument();
});
