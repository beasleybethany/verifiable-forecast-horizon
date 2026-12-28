import {render,screen,fireEvent,cleanup} from "@testing-library/react";
import {afterEach,expect,it} from "vitest";
import {OfflineValidationReadout} from "./OfflineValidationReadout";
afterEach(cleanup);
it("shows the dated failed research result, not a production validation or profit claim",()=>{
  render(<OfflineValidationReadout asset="BTC"/>);
  expect(screen.getByText("Offline study failed its gates")).toBeVisible();
  expect(screen.getByText("767 / 192")).toBeVisible();
  expect(screen.getByText("5 of 5")).toBeVisible();
  expect(screen.getByText(/not a production validation record/)).toBeVisible();
  expect(screen.getByText(/Model 0.1866 · baseline 0.1419/)).toBeVisible();
});
it("distinguishes DOGE insufficient observed data from completed existing-method folds",()=>{
  render(<OfflineValidationReadout asset="DOGE"/>);
  fireEvent.click(screen.getByText("Checks without filled price gaps"));
  expect(screen.getByText(/142 samples remained/)).toBeVisible();
  expect(screen.getByText(/Insufficient observed history/)).toBeVisible();
});
it("does not label commodity markets with a crypto model test",()=>{
  render(<OfflineValidationReadout asset="GOLD"/>);
  expect(screen.queryByRole("region",{name:"Historical offline validation study"})).not.toBeInTheDocument();
});
