import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WindowAuditCard } from "./WindowAuditCard";
import { buildWindowAudits } from "@/lib/desk/window-audit";

vi.mock("@/lib/desk/window-audit", () => ({ buildWindowAudits: vi.fn() }));
const saved = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  vi.clearAllMocks();
  if (saved) Object.defineProperty(navigator, "clipboard", saved);
  else Reflect.deleteProperty(navigator, "clipboard");
});
const audit = {
  key: "test",
  ticker: "KXBTC15M-TEST",
  end: Date.UTC(2026, 11, 21, 18),
  text: "Official Kalshi result recorded: YES\nNo real orders.",
};
async function openAudit() {
  vi.mocked(buildWindowAudits).mockReturnValue([audit]);
  render(<WindowAuditCard rows={[]} />);
  const summary = screen.getByText("Copy a settled-window audit");
  const panel = summary.closest("details")!;
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  panel.open = true;
  fireEvent(panel, new Event("toggle"));
  return screen.findByRole("button", { name: "Copy audit text" });
}

it("copies only the shown audit after a click", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const copy = await openAudit();
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(copy);
  expect(await screen.findByText("Window audit copied.")).toBeVisible();
  expect(writeText).toHaveBeenCalledWith(audit.text);
});

it("keeps selectable audit text when clipboard access is denied", async () => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
  });
  fireEvent.click(await openAudit());
  expect(await screen.findByText(/Clipboard unavailable/)).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Window audit text" })).toHaveValue(audit.text);
});
