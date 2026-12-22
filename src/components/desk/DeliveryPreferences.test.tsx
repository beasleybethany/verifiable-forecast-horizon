import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeliveryPreferences } from "./DeliveryPreferences";
afterEach(cleanup);
it.each(["denied", "unsupported"] as const)("explains %s and prevents enabling alerts",permission=>{
  const toggle=vi.fn();
  render(<DeliveryPreferences alerts={false} permission={permission} onToggle={toggle} />);
  const button=screen.getByRole("button",{name:"Enable browser alerts"});
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("aria-disabled","true");
  expect(screen.getByText(permission==="denied"?/blocked in browser settings/:/not supported in this browser/)).toBeVisible();
  fireEvent.click(button);
  expect(toggle).not.toHaveBeenCalled();
  expect(screen.getByText(/Delivery status unavailable/)).toBeVisible();
});
it("allows turning off a saved preference after browser permission was revoked",()=>{
  const toggle=vi.fn();
  render(<DeliveryPreferences alerts permission="denied" onToggle={toggle} />);
  fireEvent.click(screen.getByRole("button",{name:"Turn off saved alert preference"}));
  expect(toggle).toHaveBeenCalledOnce();
});