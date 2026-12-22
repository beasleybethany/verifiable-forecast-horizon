import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ForecastResult } from "@/lib/desk/forecast";
import { MarketSizingCard } from "./Panels";

it("labels a manual YES price as hypothetical and keeps sizing unavailable even if outside the window",()=>{
  const f = { yesCost:.57, edgeYes:.04, modelValidated:false, reason:"Outside the decision window", signal:"NO SIGNAL", gate:"window", netEdge:.04, side:"YES", yesFee:.02, extraCost:.01 } as ForecastResult;
  const onManual=vi.fn();
  render(<MarketSizingCard market={undefined} f={f} manual="57" onManual={onManual} bankroll="100" onBankroll={()=>{}} />);
  expect(screen.getByText("Hypothetical YES edge after costs · not a signal")).toBeVisible();
  expect(screen.getByText("+4.0%")).toBeVisible();
  expect(screen.getByText(/Model not validated/)).toBeVisible();
  expect(screen.queryByText(/paper size/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:"Return to current quote"}));
  expect(onManual).toHaveBeenCalledWith("");
});
