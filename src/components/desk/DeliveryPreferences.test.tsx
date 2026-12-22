import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeliveryPreferences } from "./DeliveryPreferences";
vi.mock("./TelegramDelivery",()=>({TelegramDelivery:()=> <div>Live Telegram delivery controls</div>}));
afterEach(cleanup);
it.each(["denied", "unsupported"] as const)("explains %s and prevents enabling alerts",permission=>{
  const toggle=vi.fn();
  render(<DeliveryPreferences alerts={false} permission={permission} onToggle={toggle} />);
  const button=screen.getByRole("button",{name:"Browser alerts unavailable"});
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("aria-disabled","true");
  expect(screen.getByText(permission==="denied"?/blocked in browser or device settings/:/not supported in this browser/)).toBeVisible();
  fireEvent.click(button);
  expect(toggle).not.toHaveBeenCalled();
  expect(screen.getByText("Live Telegram delivery controls")).toBeVisible();
});
it("allows turning off a saved preference after browser permission was revoked",()=>{
  const toggle=vi.fn();
  render(<DeliveryPreferences alerts permission="denied" onToggle={toggle} />);
  fireEvent.click(screen.getByRole("button",{name:"Turn off saved alert preference"}));
  expect(toggle).toHaveBeenCalledOnce();
});
it("distinguishes granted permission from actually enabled foreground alerts and installation from push delivery",()=>{
  render(<DeliveryPreferences alerts={false} permission="granted" onToggle={()=>{}} />);
  expect(screen.getByRole("button",{name:"Enable browser alerts"})).toBeEnabled();
  expect(screen.getByText(/Background Web Push delivery is not configured/)).toBeVisible();
  fireEvent.click(screen.getByText("Install Horizon on iPhone or iPad"));
  expect(screen.getByText(/Add to Home Screen/)).toBeVisible();
  expect(screen.getByText(/Installation alone does not enable alerts/)).toBeVisible();
});
