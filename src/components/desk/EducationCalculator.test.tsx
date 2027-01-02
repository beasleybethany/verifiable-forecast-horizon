import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { EducationCalculator } from "./EducationCalculator";

afterEach(cleanup);

function calculator() {
  return within(screen.getByRole("region", { name: "Fee, spread & position risk calculator" }));
}
function value(label: string) {
  const labelNode = calculator().getByText(label, { exact: true });
  return labelNode.nextElementSibling?.textContent;
}
it("renders the independently modeled sample cost without account data", () => {
  render(<EducationCalculator />);
  expect(value("Total entry cost incl. fee")).toBe("$51.75");
  expect(value("Maximum loss")).toBe("$51.75");
  expect(value("Payout if correct")).toBe("$100.00");
  expect(value("Break-even win rate")).toBe("51.75%");
  expect(calculator().getByText("Asymmetric risk meter")).toBeVisible();
  expect(calculator().getByText("Above the entered cap.")).toBeVisible();
  expect(calculator().getByText(/cannot place an order/)).toBeVisible();
  expect(calculator().getByRole("textbox", { name: "Contract entry price ($)" })).toHaveClass(
    "min-h-11",
  );
});
it("recomputes after safe hypothetical edits and rejects invalid input", () => {
  render(<EducationCalculator />);
  fireEvent.change(calculator().getByRole("textbox", { name: "Sample contracts" }), {
    target: { value: "10" },
  });
  expect(value("Total entry cost incl. fee")).toBe("$5.175");
  expect(calculator().getByText("Within the entered cap.")).toBeVisible();
  fireEvent.change(calculator().getByRole("textbox", { name: "Contract entry price ($)" }), {
    target: { value: "1.01" },
  });
  expect(calculator().getByText("Check these inputs")).toBeVisible();
  expect(calculator().queryByText("Maximum loss", { exact: true })).toBeNull();
  fireEvent.click(calculator().getByRole("button", { name: "Reset sample" }));
  expect(value("Total entry cost incl. fee")).toBe("$51.75");
});
it("labels a sample crossing limit as taker and computes spread and early exit", () => {
  render(<EducationCalculator />);
  fireEvent.change(calculator().getByRole("combobox", { name: "Fee scenario" }), {
    target: { value: "maker_0pct" },
  });
  expect(value("Total entry cost incl. fee")).toBe("$50.00");
  fireEvent.change(calculator().getByRole("textbox", { name: "Example best bid ($)" }), {
    target: { value: "0.48" },
  });
  fireEvent.change(calculator().getByRole("textbox", { name: "Example best ask ($)" }), {
    target: { value: "0.50" },
  });
  expect(calculator().getByText("Crossing the spread:")).toBeInTheDocument();
  expect(value("Total entry cost incl. fee")).toBe("$51.75");
  expect(value("Quoted spread per contract")).toBe("$0.02");
  fireEvent.change(calculator().getByRole("textbox", { name: "Example sell price ($)" }), {
    target: { value: "0.60" },
  });
  fireEvent.change(calculator().getByRole("textbox", { name: "Example exit best bid ($)" }), {
    target: { value: "0.60" },
  });
  expect(value("Estimated exit fee")).toBe("$1.68");
  expect(value("Result after both fees")).toBe("$6.57");
});
