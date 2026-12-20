import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { MarketView } from "@/lib/desk/types";
import { PracticeTrades } from "./PracticeTrades";

afterEach(() => localStorage.clear());
it("saves a fresh simulated trade in this browser and prevents a second entry", () => {
  const now = Date.now();
  const market = { ticker: "TEST-BTC", asset: "BTC", rulesSha256: "mock", mappingVerified: true,
    status: "active", windowStart: now - 60_000, windowEnd: now + 60_000,
    fetchedAt: now, yesAsk: 0.50, noAsk: 0.51 } as MarketView;
  const { unmount } = render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  const yes = screen.getByRole("button", { name: /Practice YES/ });
  expect(yes).toBeEnabled();
  fireEvent.click(yes);
  expect(screen.getByText("Practice trade saved. No order was sent.")).toBeVisible();
  expect(screen.getByText("Waiting for a matching official result")).toBeVisible();
  expect(screen.getByRole("button", { name: /Practice NO/ })).toBeDisabled();
  unmount();
  render(<PracticeTrades market={market} now={now} enabled feeVerified records={[]} />);
  expect(screen.getByText("Waiting for a matching official result")).toBeVisible();
});
it("does not let the user practice against a disconnected feed", () => {
  render(<PracticeTrades market={undefined} now={Date.now()} enabled={false} feeVerified={false} records={[]} />);
  expect(screen.getByRole("button", { name: /Practice YES/ })).toBeDisabled();
});
