import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SimulatedCalibrationLog } from "./SimulatedCalibrationLog";
import { SIMULATED_CALIBRATION_KEY } from "@/lib/desk/simulated-calibration";
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
const region = () =>
  within(screen.getByRole("region", { name: "Simulated outcome & break-even log" }));
const value = (label: string) =>
  region().getByText(label, { exact: true }).nextElementSibling?.textContent;
const add = (outcome: "win" | "loss" = "win") => {
  fireEvent.change(region().getByRole("combobox", { name: "Hypothetical outcome" }), {
    target: { value: outcome },
  });
  fireEvent.click(region().getByRole("button", { name: "Add hypothetical sample" }));
};
it("adds and reloads only a user-chosen made-up sample; no official or practice records touched", () => {
  localStorage.setItem("unrelated-practice-key", "untouched");
  const app = render(<SimulatedCalibrationLog />);
  expect(value("Quantity-weighted all-in break-even")).toBe("NOT AVAILABLE");
  fireEvent.click(region().getByRole("button", { name: "Add hypothetical sample" }));
  expect(localStorage.getItem(SIMULATED_CALIBRATION_KEY)).toBeNull();
  add();
  expect(value("Sample count")).toBe("1");
  expect(value("Quantity-weighted all-in break-even")).toBe("51.75%");
  expect(value("Quantity-weighted win rate")).toBe("100.00%");
  expect(localStorage.getItem("unrelated-practice-key")).toBe("untouched");
  expect(region().getByRole("combobox", { name: "Hypothetical outcome" })).toHaveValue("");
  app.unmount();
  render(<SimulatedCalibrationLog />);
  expect(value("Sample count")).toBe("1");
});
it("rejects invalid entry and provides accessible confirmation and cancellation for each deletion", () => {
  render(<SimulatedCalibrationLog />);
  fireEvent.change(region().getByRole("textbox", { name: "Sample entry price ($)" }), {
    target: { value: "1.01" },
  });
  add();
  expect(value("Sample count")).toBe("0");
  expect(localStorage.getItem(SIMULATED_CALIBRATION_KEY)).toBeNull();
  fireEvent.change(region().getByRole("textbox", { name: "Sample entry price ($)" }), {
    target: { value: "0.50" },
  });
  add();
  add("loss");
  expect(value("Sample count")).toBe("2");
  fireEvent.click(region().getByRole("button", { name: "Remove sample 1" }));
  expect(value("Sample count")).toBe("2");
  fireEvent.click(region().getByRole("button", { name: "Cancel" }));
  expect(value("Sample count")).toBe("2");
  fireEvent.click(region().getByRole("button", { name: "Remove sample 1" }));
  fireEvent.click(region().getByRole("button", { name: "Confirm sample removal" }));
  expect(value("Sample count")).toBe("1");
  fireEvent.click(region().getByRole("button", { name: "Clear all sample rows" }));
  expect(value("Sample count")).toBe("1");
  fireEvent.click(region().getByRole("button", { name: "Confirm clear sample log" }));
  expect(value("Sample count")).toBe("0");
});
it("preserves corrupt data until explicit double confirmation and never silently repairs it", () => {
  const raw = '{"version":99,"samples":[]}';
  localStorage.setItem(SIMULATED_CALIBRATION_KEY, raw);
  render(<SimulatedCalibrationLog />);
  expect(region().queryByRole("button", { name: "Add hypothetical sample" })).toBeNull();
  fireEvent.click(region().getByRole("button", { name: "Clear unreadable sample log" }));
  fireEvent.click(region().getByRole("button", { name: "Cancel" }));
  expect(localStorage.getItem(SIMULATED_CALIBRATION_KEY)).toBe(raw);
  fireEvent.click(region().getByRole("button", { name: "Clear unreadable sample log" }));
  fireEvent.click(region().getByRole("button", { name: "Confirm clear sample log" }));
  expect(value("Sample count")).toBe("0");
});
it("fails visibly rather than claiming persistence when a storage write fails", () => {
  render(<SimulatedCalibrationLog />);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("blocked");
  });
  add();
  expect(value("Sample count")).toBe("0");
  expect(region().getByText(/No successful save was recorded/)).toBeVisible();
});
it("does not overwrite newer samples in another browser tab", () => {
  render(<SimulatedCalibrationLog />);
  const ahead =
    '{"version":1,"samples":[{"id":50,"quantity":"1","entryPrice":"0.50","feeType":"maker_0pct","accountType":"direct","priceGrid":"whole_cent","fractional":false,"outcome":"loss"}]}';
  localStorage.setItem(SIMULATED_CALIBRATION_KEY, ahead);
  add();
  expect(localStorage.getItem(SIMULATED_CALIBRATION_KEY)).toBe(ahead);
  expect(region().getByText(/saved log changed/)).toBeVisible();
});
