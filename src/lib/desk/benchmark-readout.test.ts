import { describe,expect,it } from "vitest";
import { benchmarkReadout, benchmarkDirectMemberCounterfactual, directMemberTakerFeeUnits } from "./benchmark-readout";
const row={asset:"BTC",side:"YES",official_result:"YES",pnl_units:4200,skip_reason:null};
describe("benchmark result display",()=>{
  it("uses the same asset scope for totals, rows and skip categories",()=>{
    const rows=[row,
      {...row,asset:"ETH",official_result:"NO",pnl_units:-8000},
      {...row,official_result:null,pnl_units:null},
      {...row,side:null,official_result:null,pnl_units:null,skip_reason:"Kalshi quote unavailable or cooling down"},
      {...row,asset:"SOL",side:null,official_result:null,pnl_units:null,skip_reason:"Quote was stale or missing"}];
    expect(benchmarkReadout(rows,"BTC")).toMatchObject({settled:1,netUnits:4200,wins:1,losses:0,skipped:1,pending:1,incomplete:0,
      reasons:[["Kalshi quote unavailable or rate-limited",1]]});
    expect(benchmarkReadout(rows,null)).toMatchObject({settled:2,netUnits:-3800,skipped:2,pending:1});
    expect(benchmarkReadout(rows,"GOLD")).toMatchObject({rows:[],settled:0,skipped:0});
  });
  it("does not score an incomplete, conflicting or nonfinite row",()=>{
    const result=benchmarkReadout([
      {...row,pnl_units:null},
      {...row,pnl_units:NaN},
      {...row,official_result:"VOID"},
      {...row,side:null,skip_reason:null},
      {...row,skip_reason:"No capture within the paper decision window"},
      {...row,side:null,pnl_units:null,official_result:null,skip_reason:"unexpected detail"},
    ],null);
    expect(result).toMatchObject({settled:0,pending:0,incomplete:5,skipped:1,netUnits:0,reasons:[["Other recorded reason",1]]});
  });
});

describe("hypothetical direct-member fee rounding", () => {
  it.each([[9900,7],[9890,8],[9780,16],[5000,175],[1,1],[9999,1]])(
    "rounds %s ask units to %s fee units exactly", (ask, fee) => {
      expect(directMemberTakerFeeUnits(ask)).toBe(fee);
    },
  );
  it.each([null, 0, -1, 10_000, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    "rejects invalid or missing ask %s", ask => expect(directMemberTakerFeeUnits(ask)).toBeNull(),
  );
  const settled = Object.freeze({
    ...row, series:"KXBTC15M", ticker:"KXBTC15M-26DEC310100-00",
    window_end:"2026-12-31T06:00:00Z", quote_at:"2026-12-31T05:59:00Z",
    ask_units:9900, fee_units:100, pnl_units:0,
  });
  it("preserves exact stored cashflow and ignores pending and skipped records", () => {
    const loss = Object.freeze({...settled, side:"NO", ask_units:5000, fee_units:200, pnl_units:-5200,
      ticker:"KXBTC15M-26DEC310115-15",window_end:"2026-12-31T06:15:00Z"});
    const pending = {...settled, official_result:null, pnl_units:null};
    const skip = {...settled, side:null, official_result:null, pnl_units:null, skip_reason:"Quote was stale or missing"};
    const rows = Object.freeze([settled, loss, pending, skip]);
    expect(benchmarkReadout(rows,null)).toMatchObject({settled:2,netUnits:-5200,pending:1,skipped:1});
    expect(benchmarkDirectMemberCounterfactual(rows,2)).toEqual({settled:2,feeUnits:182,netUnits:-5082});
    expect(benchmarkReadout(rows,null).netUnits).toBe(-5200);
  });
  it("fails closed for mismatches, incomplete rows, duplicate windows, and unknown schedules", () => {
    expect(benchmarkDirectMemberCounterfactual([],0)).toBeNull();
    expect(benchmarkDirectMemberCounterfactual([settled],2)).toBeNull();
    expect(benchmarkDirectMemberCounterfactual([settled,settled],2)).toBeNull();
    expect(benchmarkDirectMemberCounterfactual([settled,{...settled,window_end:"2026-12-31T06:15:00Z"}],2)).toBeNull();
    for (const bad of [
      {...settled,pnl_units:1},{...settled,ask_units:null},{...settled,fee_units:null},
      {...settled,pnl_units:null},{...settled,official_result:"VOID"},{...settled,ticker:null},
      {...settled,ticker:"KXETH15M-26DEC310100-00"},{...settled,window_end:"invalid"},
      {...settled,series:"UNKNOWN",ticker:"UNKNOWN-TEST"},{...settled,asset:"ETH"},
    ]) expect(benchmarkDirectMemberCounterfactual([bad],1)).toBeNull();
    expect(benchmarkDirectMemberCounterfactual([settled,{...settled,pnl_units:null}],1)).toBeNull();
  });
});
