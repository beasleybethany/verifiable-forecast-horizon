import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CandleChart } from "./CandleChart";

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
});
