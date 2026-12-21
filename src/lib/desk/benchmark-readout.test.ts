import { describe,expect,it } from "vitest";
import { benchmarkReadout } from "./benchmark-readout";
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
