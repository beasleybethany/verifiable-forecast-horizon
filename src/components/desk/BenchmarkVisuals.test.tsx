import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { BenchmarkVisuals } from "./BenchmarkVisuals";
import type { BenchmarkExportRow } from "@/lib/desk/benchmark-readout";

it("shows eight keyboard-selectable slots and keeps fee dollars explicit", async () => {
  const rows: BenchmarkExportRow[] = [0, 1].map((i) => ({
    asset: "BTC",
    series: "KXBTC15M",
    ticker: `KXBTC15M-${i}`,
    window_end: new Date(Date.UTC(2026, 11, 21, 18, i * 15)).toISOString(),
    side: "YES",
    official_result: "YES",
    pnl_units: 4900,
    ask_units: 5000,
    fee_units: 100,
    quote_at: null,
    skip_reason: null,
  }));
  render(<BenchmarkVisuals rows={rows} asset="BTC" />);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  const details = screen.getByText("Coverage and fee charts").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("columnheader")).toHaveLength(9);
  expect(within(table).getAllByText("Settled simulation")).toHaveLength(2);
  const fee = screen.getByRole("region", { name: "Simulated result before and after fees" });
  expect(within(fee).getByText("+$0.9800")).toBeVisible();
  expect(within(fee).getByText("$0.0200")).toBeVisible();
  fireEvent.change(screen.getByRole("combobox", { name: "Windows" }), { target: { value: "0" } });
  expect(within(table).queryByText("Settled simulation")).not.toBeInTheDocument();
});
