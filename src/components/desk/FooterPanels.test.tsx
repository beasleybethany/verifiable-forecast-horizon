import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FooterPanels } from "./FooterPanels";
import { renderToString } from "react-dom/server";

afterEach(cleanup);

describe("System Health diagnostics control", () => {
  it("provides a 44px minimum touch target in both expanded and collapsed states", () => {
    render(<FooterPanels state={null} spot={undefined} feeds={[]} clockOffset={0}
      retry={0} lastError={null} incidents={[]} audits={[]} />);
    const button = screen.getByRole("button", { name: "Show diagnostics" });
    expect(button).toHaveClass("min-h-11", "min-w-11");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    const expanded = screen.getByRole("button", { name: "Hide diagnostics" });
    expect(expanded).toHaveClass("min-h-11", "min-w-11");
    expect(expanded).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(expanded);
    expect(screen.getByRole("button", { name: "Show diagnostics" })).toHaveAttribute("aria-expanded", "false");
  });
});

it("prevents taps on the server-rendered control before hydration, then enables the real control", () => {
  const props = { state: null, spot: undefined, feeds: [], clockOffset: 0, retry: 0,
    lastError: null, incidents: [], audits: [] };
  const server = document.createElement("div");
  server.innerHTML = renderToString(<FooterPanels {...props} />);
  expect(server.querySelector("button")).toBeDisabled();
  render(<FooterPanels {...props} />);
  const button = screen.getByRole("button",{ name: "Show diagnostics" });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(screen.getByRole("button",{ name: "Hide diagnostics" })).toHaveAttribute("aria-expanded","true");
});
