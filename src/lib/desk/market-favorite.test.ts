import {describe,expect,it} from "vitest";
import {planMarketFavorite,scoreMarketFavorite,type FavoriteSnapshot} from "./market-favorite";

const quote: FavoriteSnapshot = {yesAsk:"0.9150",yesBid:"0.9010",noAsk:"0.0990",noBid:"0.0850",observedAt:1000};
describe("paper-only market favorite",()=>{
  it("uses the two-sided midpoint for selection, actual ask for cost, and estimated fees",()=>{
    expect(planMarketFavorite(quote,1001)).toMatchObject({side:"YES",askUnits:9150,feeUnits:100});
    expect(planMarketFavorite({...quote,yesAsk:quote.noAsk,yesBid:quote.noBid,noAsk:quote.yesAsk,noBid:quote.yesBid},1001))
      .toMatchObject({side:"NO",askUnits:9150,feeUnits:100});
    expect(scoreMarketFavorite("YES","YES",9150,100)).toBe(750);
    expect(scoreMarketFavorite("YES","NO",9150,100)).toBe(-9250);
  });
  it("rejects stale, future, missing, crossed and inconsistent quotes",()=>{
    expect(planMarketFavorite(quote,5001)).toHaveProperty("reason");
    expect(planMarketFavorite(quote,999)).toHaveProperty("reason");
    expect(planMarketFavorite({...quote,yesBid:undefined},1001)).toHaveProperty("reason");
    expect(planMarketFavorite({...quote,yesBid:"0.9999"},1001)).toHaveProperty("reason");
    expect(planMarketFavorite({...quote,noAsk:"0.0920",noBid:"0.0991"},1001)).toHaveProperty("reason");
    expect(planMarketFavorite({...quote,yesAsk:"0.9100002"},1001)).toHaveProperty("reason");
  });
  it("does not force an entry on a tied midpoint or go above $1 including fees",()=>{
    expect(planMarketFavorite({yesAsk:"0.51",yesBid:"0.49",noAsk:"0.51",noBid:"0.49",observedAt:1000},1001)).toMatchObject({reason:expect.stringContaining("tied")});
    expect(planMarketFavorite({yesAsk:"0.9970",yesBid:"0.9900",noAsk:"0.0100",noBid:"0.0030",observedAt:1000},1001)).toMatchObject({reason:expect.stringContaining("$1")});
  });
});
