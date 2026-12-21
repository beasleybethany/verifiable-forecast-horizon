import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ResultReadout } from "./ResultReadout";
afterEach(cleanup);
it("doesn’t present absent results as a zero-dollar gain",()=>{
  render(<ResultReadout settled={0} waiting={0} skipped={5} net={null}/>);
  expect(screen.getByText("Not scored yet")).toBeVisible();
  expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
});
it("distinguishes a simulated loss from waiting or skipped checks",()=>{
  render(<ResultReadout settled={2} waiting={1} skipped={9} net={-.47}/>);
  expect(screen.getByText("−$0.47")).toBeVisible();
  expect(screen.getByText("Waiting")).toBeVisible();
  expect(screen.getByText("Skipped")).toBeVisible();
});
