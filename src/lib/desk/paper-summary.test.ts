import {expect,it} from "vitest";
import {summarizePaper,type PaperRecord} from "./paper-summary";

const row = (patch:Partial<PaperRecord> = {}):PaperRecord => ({
  ticker:"R1",kind:"paper",minute:11,window_start:"2026-12-28T00:00:00Z",
  captured_at:"2026-12-28T00:11:00Z",missed:false,signal:"NO SIGNAL",
  side:null,entry_price:null,fees:null,net_pnl:null,official_result:"PENDING",...patch,
});
it("Home's narrow record selection preserves all paper totals and retry deduplication",()=>{
  const rows=[
    row(),
    row({ticker:"R2",missed:true}),
    row({ticker:"R3",signal:"ENTER YES",side:"YES",entry_price:.5,fees:.02,official_result:"YES",net_pnl:.48}),
    row({ticker:"R3",signal:"ENTER YES",side:"YES",entry_price:.5,fees:.02}),
    row({ticker:"R4",kind:"prediction",minute:3,signal:"ENTER NO",side:"NO",entry_price:.6,fees:.02,official_result:"NO",net_pnl:.38}),
    row({ticker:"R5",kind:"prediction",minute:6,signal:"ENTER NO",side:"NO",entry_price:.4,fees:.02}),
    row({ticker:"R6",kind:"prediction",minute:9,signal:"ENTER YES",side:null,entry_price:.4,fees:.02}),
    row({ticker:"R7",kind:"prediction",minute:12}),
    row({ticker:"R8",kind:"paper",minute:12,signal:"ENTER YES",side:"YES",entry_price:.4,fees:.02}),
  ];
  const minimal=rows.filter(r=>r.kind==="paper"||(r.kind==="prediction"&&["YES","NO"].includes(r.side??"")));
  expect(summarizePaper(minimal)).toEqual(summarizePaper(rows));
  expect(summarizePaper(minimal)).toMatchObject({paperChecks:3,paperMissed:1,paperSkipped:1,trades:2,tradeWins:2,pendingPaper:1,paper:.86});
});
