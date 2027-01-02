import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { pairedCheckpointChart } from "@/lib/desk/paired-checkpoint-chart";
import { PairedCheckpointChart } from "./PairedCheckpointChart";

vi.mock("@/lib/desk/paired-checkpoint-chart", () => ({ pairedCheckpointChart: vi.fn() }));

it("reveals exact evidence through checkpoint buttons without filling gaps", async () => {
  const start = Date.UTC(2026, 11, 21, 18);
  const window = { ticker: "KXBTC15M-FIXTURE", start, end: start + 900000 };
  const absent = {
    minute: 12 as const,
    stamp: null,
    spot: null,
    probability: null,
    midpoint: null,
    bid: null,
    ask: null,
    state: "No saved capture",
  };
  vi.mocked(pairedCheckpointChart).mockReturnValue({
    target: 100,
    conflictingRules: false,
    marks: [
      absent,
      {
        minute: 3,
        stamp: start + 180800,
        spot: 101,
        probability: 0.72,
        midpoint: 0.65,
        bid: 0.6,
        ask: 0.7,
        state: "Matched checkpoint",
      },
    ],
  });
  render(<PairedCheckpointChart rows={[]} asset="BTC" window={window} now={window.end} />);
  expect(pairedCheckpointChart).not.toHaveBeenCalled();
  const details = screen.getByText("Price and probability at each checkpoint").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  const button = await screen.findByRole("button", { name: "3 min" });
  expect(screen.getByRole("group",{name:"Choose checkpoint to inspect"})).toContainElement(button);
  expect(within(screen.getByRole("status")).getByText(/No saved capture/)).toBeVisible();
  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-pressed", "true");
  expect(
    within(screen.getByRole("status")).getByText(/Horizon YES 72.0% · Kalshi YES midpoint 65.0%/),
  ).toBeVisible();
  expect(within(screen.getByRole("status")).getByText(/60.0¢–70.0¢/)).toBeVisible();
});
