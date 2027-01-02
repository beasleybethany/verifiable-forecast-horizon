import { renderToStaticMarkup } from "react-dom/server";
import { render,screen,fireEvent,cleanup } from "@testing-library/react";
import { expect,it,afterEach } from "vitest";
import { FairMarketComparison, LiveCalibrationPanel } from "./LiveCalibrationPanel";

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

afterEach(cleanup);
const sample = (n: number, minute=3) => Array.from({length:n},(_,i)=>{
 const start=Date.parse("2026-12-21T00:00:00Z")+i*900000;
 const iso=(ms:number)=>new Date(ms).toISOString();
 return {asset:"BTC",ticker:"TEST-"+i,kind:"prediction",minute,missed:false,probability:.6,official_result:"YES",model_version:"baseline-gauss",rules_sha256:"a".repeat(64),window_start:iso(start),window_end:iso(start+900000),scheduled_at:iso(start+minute*60000),captured_at:iso(start+minute*60000+100),settled_at:iso(start+901000)};
});
it("locks the calibration plot and table below 20 settled eligible windows",()=>{
 const html=renderToStaticMarkup(<LiveCalibrationPanel rows={sample(19)} asset="BTC"/>);
 expect(html).toContain("Calibration bins are locked: insufficient sample (N=19; 20 required).");
 expect(html).not.toContain("Reliability plot");
 expect(html).not.toContain("Predicted YES bin");
});
it("allows bins from 20 while keeping the existing 30-window score threshold",()=>{
 const html=renderToStaticMarkup(<LiveCalibrationPanel rows={sample(20)} asset="BTC"/>);
 expect(html).toContain("Predicted YES bin");
 expect(html).toContain("30 required for descriptive scores");
 expect(html).not.toContain("Calibration bins are locked");
});

it("defaults to the earliest recorded mark and switches to a separately scored later mark",()=>{
 const early=sample(31),late=sample(19,12);
 render(<LiveCalibrationPanel rows={[...early,...late]} asset="BTC"/>);
 expect(screen.getByRole("combobox",{name:"Time checked"})).toHaveValue("3");
 expect(screen.getByText(/31 eligible windows/)).toBeVisible();
 fireEvent.change(screen.getByRole("combobox",{name:"Time checked"}),{target:{value:"12"}});
 expect(screen.getByText(/19 eligible windows/)).toBeVisible();
 expect(screen.getByText(/Calibration bins are locked/)).toBeVisible();
});

it("renders each reliability-chart tooltip as a single readable title",()=>{
 const html=renderToStaticMarkup(<LiveCalibrationPanel rows={sample(30)} asset="BTC"/>);
 expect(html).toContain("<title>60–70% · 30 windows · observed 100.0%</title>");
});

it("adds the descriptive 200-window warning without changing comparison or calibration score gates",()=>{
 const small=renderToStaticMarkup(<FairMarketComparison paired={{n:199,missing:0,forecastBrier:.17,marketBrier:.19}} baseline/>);
 expect(small).toContain("SAMPLE_TOO_SMALL");
 expect(small).toContain("0.1700");
 const boundary=renderToStaticMarkup(<FairMarketComparison paired={{n:200,missing:0,forecastBrier:.17,marketBrier:.19}} baseline/>);
 expect(boundary).not.toContain("SAMPLE_TOO_SMALL");
 const calibration=renderToStaticMarkup(<LiveCalibrationPanel rows={sample(199)} asset="BTC"/>);
 expect(calibration).toContain("fewer than 200 eligible windows");
 expect(calibration).toContain("Brier score (lower is better)");
});

it("exposes the comparison as a named group rather than a generic container",()=>{
  render(<FairMarketComparison paired={{n:30,missing:7,forecastBrier:.17,marketBrier:.19}} baseline/>);
  expect(screen.getByRole("group",{name:"Same-checkpoint market comparison"})).toHaveTextContent("Simple baseline");
});
