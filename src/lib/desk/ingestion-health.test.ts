import { describe, expect, it } from "vitest";
import { ingestionHealth, requestOutcome } from "./ingestion-health";
import { CB_DEFERRED_AFTER_429 } from "./ingestion-pool";

const now=Date.UTC(2026,10,28,6,30);
const assets=["BTC","ETH"];
const fresh={BTC:{max:new Date(now-60_000).toISOString()},ETH:{max:new Date(now-120_000).toISOString()}};
const success={provider:"coinbase" as const,asset:"BTC",status:"succeeded" as const,rows:2};
const deferred={provider:"coinbase" as const,asset:"ETH",status:"deferred" as const,rows:0};

describe("ingestion evidence",()=>{
  it("requires stored candle timestamps to identify complete UTC minutes", () => {
    for (const invalid of [now, now - 30_000, now - 90_000]) {
      const stored = { ...fresh, ETH: { max: new Date(invalid).toISOString() } };
      const health = ingestionHealth(assets, [success], stored, now);
      expect(health.healthy).toBe(false);
      expect(health.data.find(row => row.asset === "ETH")?.status).toBe("unavailable");
    }
    expect(ingestionHealth(assets, [success], fresh, now).healthy).toBe(true);
  });
  it("distinguishes actual successes, failures and deferrals, even with zero rows",()=>{
    expect(requestOutcome({kind:"cb",asset:"BTC"},{status:"fulfilled",value:0})).toEqual({provider:"coinbase",asset:"BTC",status:"succeeded",rows:0});
    expect(requestOutcome({kind:"cb",asset:"ETH"},{status:"rejected",reason:new Error(CB_DEFERRED_AFTER_429)})).toMatchObject({status:"deferred",rows:0});
    expect(requestOutcome({kind:"cb",asset:"BTC"},{status:"rejected",reason:new Error("api.exchange.coinbase.com HTTP 429")})).toMatchObject({status:"failed",rows:0,httpStatus:429});
    expect(requestOutcome({kind:"kw",asset:"BTC"},{status:"rejected",reason:new Error(CB_DEFERRED_AFTER_429)})).toMatchObject({status:"failed",rows:0});
    expect(requestOutcome({kind:"cb",asset:"BTC"},{status:"fulfilled",value:NaN})).toMatchObject({status:"failed",rows:0});
  });
  it("never reports zero fetched candles healthy, even if stored timestamps are fresh",()=>{
    const x=ingestionHealth(assets,[{...success,rows:0}],fresh,now);
    expect(x).toMatchObject({healthy:false,status:"no_new_candles",freshness:"fresh",candlesFetched:0,succeeded:1,deferred:0,failed:0});
    expect(ingestionHealth(assets,[],fresh,now).healthy).toBe(false);
  });
  it("requires all assets to have fresh stored candles and no failed or deferred requests",()=>{
    expect(ingestionHealth(assets,[success],fresh,now)).toMatchObject({healthy:true,status:"healthy",freshness:"fresh",candlesFetched:2});
    expect(ingestionHealth(assets,[success,deferred],fresh,now)).toMatchObject({healthy:false,status:"deferred",deferred:1});
    expect(ingestionHealth(assets,[success,{...deferred,status:"failed"}],fresh,now)).toMatchObject({healthy:false,status:"failed",failed:1});
    expect(ingestionHealth(assets,[success],{...fresh,ETH:{max:new Date(now-120_001).toISOString()}},now)).toMatchObject({healthy:false,status:"stale_data",freshness:"stale"});
  });
  it("fails closed on missing readback, unknown or future timestamps and incomplete asset data",()=>{
    expect(ingestionHealth(assets,[success],null,now)).toMatchObject({healthy:false,freshness:"unavailable"});
    expect(ingestionHealth(assets,[success],{BTC:fresh.BTC},now)).toMatchObject({healthy:false,freshness:"unavailable"});
    expect(ingestionHealth(assets,[success],{...fresh,ETH:{max:"bad"}},now).healthy).toBe(false);
    expect(ingestionHealth(assets,[success],{...fresh,ETH:{max:new Date(now+1).toISOString()}},now).healthy).toBe(false);
  });
  it("does not retain arbitrary upstream error content in telemetry",()=>{
    const x=requestOutcome({kind:"kw",asset:"BTC"},{status:"rejected",reason:new Error("secret fixture text HTTP 403")});
    expect(JSON.stringify(x)).not.toContain("secret fixture");
    expect(x).toMatchObject({status:"failed",httpStatus:403});
  });
});
