import { renderToStaticMarkup } from "react-dom/server";
import { expect,it } from "vitest";
import { FairMarketComparison } from "./LiveCalibrationPanel";

it("withholds matched scores when coverage is too low",()=>{
  const html=renderToStaticMarkup(<FairMarketComparison paired={{n:2,missing:8,forecastBrier:.17,marketBrier:.19}} baseline/>);
  expect(html).toContain("Not enough matches to compare yet.");
  expect(html).not.toContain("0.1700");
});

it("labels the baseline separately from the market and does not claim validation",()=>{
  const html=renderToStaticMarkup(<FairMarketComparison paired={{n:30,missing:7,forecastBrier:.17,marketBrier:.19}} baseline/>);
  expect(html).toContain("Simple baseline");
  expect(html).toContain("Kalshi price midpoint");
  expect(html).toContain("0.1700");
  expect(html).toContain("0.1900");
  expect(html).toContain("10.5%");
  expect(html).toContain("Brier skill vs. Kalshi");
  expect(html).toContain("not a fill or a measure of profit");
});
