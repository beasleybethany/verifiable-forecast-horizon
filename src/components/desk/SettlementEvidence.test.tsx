import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SettlementEvidence } from "./SettlementEvidence";
afterEach(cleanup);
it("filters recent records, shows Central time and retains the exact source timestamp", () => {
  const common = { received_at: "2026-12-21T04:30:33Z", result: "YES", rules_sha256: "test-fingerprint", source_url: "https://kalshi.com/" };
  render(<SettlementEvidence status="success" rows={[{ ...common, id: "1", ticker: "KXBTC15M-TEST" }, { ...common, id: "2", ticker: "KXETH15M-TEST" }]} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  btc " } });
  expect(screen.queryByText("KXETH15M-TEST")).not.toBeInTheDocument();
  expect(screen.getByText("KXBTC15M-TEST")).toBeVisible();
  expect(screen.getByText(/10:30:33 PM CST/)).toHaveAttribute("datetime", common.received_at);
  fireEvent.click(screen.getByText("Details"));
  expect(screen.getByText(/test-fingerprint/)).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nope" } });
  expect(screen.getByRole("status")).toHaveTextContent("No matching ticker");
});
