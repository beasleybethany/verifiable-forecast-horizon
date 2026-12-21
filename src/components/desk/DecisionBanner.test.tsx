import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, NO_GUARDS, forecast, type ForecastResult } from "@/lib/desk/forecast";
import { DecisionBanner } from "./Panels";

afterEach(cleanup);
const base = forecast({
  market: null, config: DEFAULT_CONFIG, guards: NO_GUARDS, now: 0,
  live: { healthy: false, median: null, feedsLive: 0, spreadPct: null, bars: [] },
});

describe("DecisionBanner verified contract direction", () => {
  it.each([
    ["ENTER YES", "YES", "UP", "ENTER YES/UP"],
    ["ENTER YES", "YES", "DOWN", "ENTER YES/DOWN"],
    ["ENTER NO", "NO", "UP", "ENTER NO/DOWN"],
    ["ENTER NO", "NO", "DOWN", "ENTER NO/UP"],
  ] as const)("maps %s using verified YES=%s (%s) to %s at equal probabilities", (signal, side, yesDirection, expected) => {
    const f: ForecastResult = { ...base, pUp: 0.5, pYes: 0.5, signal, side, modelValidated: true };
    render(<DecisionBanner f={f} market={{ mappingVerified: true, yesDirection }} preview={false} onPreview={() => {}} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });
  it("never guesses a direction when the mapping is absent or unverified", () => {
    const f: ForecastResult = { ...base, pUp: 0.7, pYes: 0.7, signal: "ENTER YES", side: "YES" };
    const { rerender } = render(<DecisionBanner f={f} market={undefined} preview={false} onPreview={() => {}} />);
    expect(screen.getByText("ENTER YES/?")).toBeInTheDocument();
    rerender(<DecisionBanner f={f} market={{ mappingVerified: false, yesDirection: "UP" }} preview={false} onPreview={() => {}} />);
    expect(screen.getByText("ENTER YES/?")).toBeInTheDocument();
  });
});

it("labels preview and never displays an entry instruction there",()=>{
  const f: ForecastResult = {...base,signal:"ENTER YES",pYes:.7,side:"YES"};
  render(<DecisionBanner f={f} market={{mappingVerified:true,yesDirection:"UP"}} preview onPreview={()=>{}}/>);
  expect(screen.getByText("Preview only")).toBeVisible();
  expect(screen.queryByText(/ENTER YES/)).not.toBeInTheDocument();
});
