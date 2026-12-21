import { expect,it } from "vitest";
import { FAVORITE_WINDOW_MS } from "./market-favorite";
import { rotateFavoriteSeries } from "./market-favorite-coverage";

it("rotates initial provider request slots evenly and deterministically without losing an asset",()=>{
  const assets=["BTC","ETH","SOL","XRP","DOGE","GOLD","SILVER","OIL","ZEC","HYPE","BNB","NEAR"];
  const start=Date.parse("2026-12-21T16:15:00Z");
  const checks=assets.map((_,i)=>rotateFavoriteSeries(assets,start+i*FAVORITE_WINDOW_MS));
  expect(checks.map(series=>series[0]).sort()).toEqual([...assets].sort());
  expect(checks.every(series=>series.length===12 && new Set(series).size===12)).toBe(true);
  expect(rotateFavoriteSeries(assets,start)).toEqual(checks[0]);
  expect(rotateFavoriteSeries(assets,start+23)).toEqual(assets);
});
