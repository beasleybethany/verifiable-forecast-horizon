import { expect, it } from "vitest";
import { parseResultsAsset } from "./results-scope";

it("allows displayed model and benchmark assets to be bookmarked", () => {
  for (const asset of ["BTC", "ETH", "SOL", "XRP", "DOGE", "GOLD", "SILVER", "OIL", "ZEC", "HYPE", "BNB", "NEAR"]) {
    expect(parseResultsAsset(asset)).toBe(asset);
  }
});

it("rejects unknown or non-string URL values without narrowing the history", () => {
  for (const value of [undefined,null,{},["BTC"],"","btc","BTC/OIL","TRUE"]) expect(parseResultsAsset(value)).toBeNull();
});
