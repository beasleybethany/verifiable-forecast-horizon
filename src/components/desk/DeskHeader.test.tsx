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
  expect(screen.getByRole("button",{name:"BTC"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("button",{name:"ETH"})).toHaveAttribute("aria-pressed","false");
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

it("uses one labeled native asset picker in the compact masthead",()=>{
  const choose=vi.fn();
  render(<DeskHeader compact asset="BTC" onAsset={choose} status="healthy" auth="authenticated"
    sound={false} onSound={()=>{}} notifications={false} notificationPermission="default" onNotifications={()=>{}} />);
  const selector=screen.getByRole("combobox",{name:"Choose market asset"});
  expect(selector).toHaveValue("BTC");
  expect(screen.queryByText("Connections & alerts")).not.toBeInTheDocument();
  fireEvent.change(selector,{target:{value:"GOLD"}});
  expect(choose).toHaveBeenCalledWith("GOLD");
});

it("links stale backend status to System Health with the last snapshot time",()=>{
  render(<DeskHeader asset="ETH" onAsset={()=>{}} status="stale" lastSnapshotAt={Date.parse("2026-12-22T04:41:33Z")} auth="authenticated"
    sound={false} onSound={()=>{}} notifications={false} notificationPermission="denied" onNotifications={()=>{}} />);
  fireEvent.click(screen.getByText("Connections & alerts"));
  const link=screen.getByRole("link",{name:/Backend status: Backend stale/});
  expect(link).toHaveAttribute("href","/desk/system-health");
  expect(link).toHaveTextContent("last snapshot");
  expect(link).toHaveTextContent("10:41:33 PM");
});