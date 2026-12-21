import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeskHeader } from "./DeskHeader";

afterEach(cleanup);
it("keeps the asset visible and collapses connection and alert controls by default", () => {
  const select = vi.fn();
  const toggleSound = vi.fn();
  const { container } = render(<DeskHeader asset="BTC" onAsset={select} status="healthy" auth="authenticated"
    sound={false} onSound={toggleSound} notifications={false} notificationPermission="default" onNotifications={() => {}} />);
  expect(screen.getByRole("heading", {name:"Horizon Observatory"})).toBeVisible();
  expect(screen.getByRole("button",{name:"BTC"})).toHaveAttribute("aria-current","true");
  fireEvent.click(screen.getByRole("button",{name:"ETH"}));
  expect(select).toHaveBeenCalledWith("ETH");
  const disclosure = container.querySelector("details")!;
  const trigger = screen.getByText("Connections & alerts");
  expect(disclosure.open).toBe(false);
  fireEvent.click(trigger);
  expect(disclosure.open).toBe(true);
  expect(screen.getByText("Kalshi key verified")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Sound Off"}));
  expect(toggleSound).toHaveBeenCalledOnce();
  fireEvent.keyDown(trigger,{key:"Escape"});
  expect(disclosure.open).toBe(false);
  expect(document.activeElement).toBe(disclosure.querySelector("summary"));
});
