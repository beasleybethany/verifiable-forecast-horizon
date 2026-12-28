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

it("shows the paired market comparison and exact early checkpoint evidence without claiming validation",()=>{
  render(<OfflineValidationReadout asset="BTC"/>);
  fireEvent.click(screen.getByText("New: comparison with Kalshi's prices"));
  expect(screen.getByText("Not validated for predictions")).toBeVisible();
  expect(screen.getByText("451 matched checkpoints across 189 separate rounds.")).toBeVisible();
  expect(screen.getByText(/373 checkpoints tested in 5 chronological stages/)).toBeVisible();
  expect(screen.getByText(/starter 79\/109 right, Kalshi 82\/109, blend 80\/109/)).toBeVisible();
  expect(screen.getByText(/Neither candidate cleared/)).toBeVisible();
});
it("does not invent an evaluated market comparison for DOGE",()=>{
  render(<OfflineValidationReadout asset="DOGE"/>);
  fireEvent.click(screen.getByText("New: comparison with Kalshi's prices"));
  expect(screen.getByText("28 matched checkpoints across 24 separate rounds.")).toBeVisible();
  expect(screen.getByText(/Too few independent rounds/)).toBeVisible();
  expect(screen.queryByText("Learned market adjustment")).not.toBeInTheDocument();
});
