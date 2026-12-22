import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CandleChart, targetLabelY } from "./CandleChart";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("candle evidence", () => {
  it("keeps exchange candles intact and leaves an elapsed minute without evidence blank", () => {
    const candles = [0, 60_000, 180_000].map((t) => ({ t, o: 10, h: 12, l: 9, c: 11, v: 5 }));
    const props = { candles, reference: null, decimals: 2, note: null };
    const chart = (live: number | null) => new DOMParser().parseFromString(
      renderToStaticMarkup(<CandleChart {...{ ...props, live }} />), "text/html",
    ).querySelector("svg")!;
    const original = chart(null);
    expect(chart(999).outerHTML).toBe(original.outerHTML);
    const positions = Array.from(original.querySelectorAll("rect"), r => Number(r.getAttribute("x")));
    expect(positions).toHaveLength(3);
    expect(positions[2]! - positions[1]!).toBeCloseTo(2 * (positions[1]! - positions[0]!));
    for (const overlay of original.querySelectorAll("path")) {
      expect(overlay.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    }
  });

  it("uses a single tooltip string without React runtime warnings", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    renderToStaticMarkup(<CandleChart candles={[{ t: 0, o: 10, h: 12, l: 9, c: 11, v: 5 }]} reference={null} decimals={2} note={null} />);
    expect(error).not.toHaveBeenCalled();
  });

  it("shows an explicit unavailable state and retries an empty failed response", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const retry = vi.fn();
    render(<CandleChart candles={[]} reference={null} decimals={2} note={null} status="success" error="No fresh verified closed candle lookback" onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No fresh verified closed candle lookback");
    fireEvent.click(screen.getByRole("button", { name: "Retry candles" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

it("moves the target pill away from adjacent price ticks",()=>{
  for(const target of [12,75,138,80]){
    const result=targetLabelY(target,[12,75,138],24,136);
    expect(result).toBeGreaterThanOrEqual(24);
    expect(result).toBeLessThanOrEqual(136);
    expect([12,75,138].every(t=>Math.abs(t-result)>=22)).toBe(true);
  }
});
it("uses a target pill wholly outside the candle plotting area",()=>{
  const svg=new DOMParser().parseFromString(renderToStaticMarkup(<CandleChart candles={[{t:0,o:10,h:12,l:9,c:11,v:5}]} reference={11} decimals={2} note={null} compact/>),"text/html").querySelector("svg")!;
  const pill=svg.querySelector('[data-target-pill] rect')!;
  const candle=svg.querySelector("g.fill-up rect")!;
  expect(Number(pill.getAttribute("x"))).toBeGreaterThan(Number(candle.getAttribute("x"))+Number(candle.getAttribute("width")));
  expect(svg.querySelector("[data-target-pill]")?.textContent).toContain("TARGET");
});
