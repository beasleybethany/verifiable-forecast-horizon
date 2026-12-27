import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SettlementEvidence } from "./SettlementEvidence";
afterEach(cleanup);
it("filters recent records, shows Central time and retains the exact source timestamp", () => {
  const common = { received_at: "2026-12-21T04:30:33Z", result: "YES", rules_sha256: "test-fingerprint", source_url: "https://kalshi.com/" };
  render(<SettlementEvidence status="success" rows={[{ ...common, id: 1, ticker: "KXBTC15M-TEST" }, { ...common, id: 2, ticker: "KXETH15M-TEST" }]} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  btc " } });
  expect(screen.queryByText("KXETH15M-TEST")).not.toBeInTheDocument();
  expect(screen.getByText("KXBTC15M-TEST")).toBeVisible();
  expect(screen.getByText(/10:30:33 PM CST/)).toHaveAttribute("datetime", common.received_at);
  fireEvent.click(screen.getByText("Details"));
  expect(screen.getByText(/test-fingerprint/)).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nope" } });
  expect(screen.getByRole("status")).toHaveTextContent("No matching ticker");
});

it("shows archive scope, actual matching count and verified receipt delay without guessing", () => {
  const common = { received_at: "2026-12-22T04:20:33Z", result: "YES", rules_sha256: "test", source_url: "" };
  render(<SettlementEvidence status="success" rows={[{...common,id:1,ticker:"KXETH15M-EXACT",close_at:"2026-12-22T04:15:00Z"},{...common,id:2,ticker:"KXBTC15M-UNKNOWN",result:"NO"}]} />);
  expect(screen.getByText(/archive covers recent public records across assets/i)).toBeVisible();
  expect(screen.getByText(/Showing 2 of 2 latest loaded records/)).toBeVisible();
  expect(screen.getByText("Delayed (+5m 33s)")).toBeVisible();
  fireEvent.click(screen.getAllByText("Details")[0]!);
  expect(screen.getByText(/does not establish the cause/)).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"BTC"}});
  expect(screen.getByText(/Showing 1 of 2 latest loaded records/)).toBeVisible();
  expect(screen.queryByText(/Delayed/)).not.toBeInTheDocument();
});

it("uses a URL-controlled query and distinguishes the two-minute boundary", () => {
  const changed = vi.fn();
  const common = { received_at: "2026-12-22T04:17:00Z", result: "YES", rules_sha256: "test", source_url: "", close_at: "2026-12-22T04:15:00Z" };
  render(<SettlementEvidence status="success" rows={[{...common,id:1,ticker:"KXETH15M-EXACT"},{...common,id:2,ticker:"KXBTC15M-EXACT"}]} tickerFilter="ETH" onTickerFilter={changed} />);
  expect(screen.getByRole("searchbox")).toHaveValue("ETH");
  expect(screen.queryByText(/Delayed/)).not.toBeInTheDocument();
  expect(screen.queryByText("KXBTC15M-EXACT")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"BTC"}});
  expect(changed).toHaveBeenCalledWith("BTC");
});

it("never claims records are loaded while waiting for the archive",()=>{
 render(<SettlementEvidence rows={[]} status="pending"/>);
 expect(screen.getByText("Loading settlement evidence…")).toBeVisible();
 expect(screen.queryByText(/All public assets loaded/)).not.toBeInTheDocument();
});
