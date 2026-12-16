import { describe, expect, it } from "vitest";
import { replayPaperLedger, type PaperEntry } from "./paper-ledger";
const credit={id:"c1",at:1,kind:"paper_credit",cents:10000} as const;
const fill={id:"f1",at:2,kind:"simulated_fill",position:"p1",ticker:"SYNTHETIC-TEST",side:"YES",quantity:2,priceCents:60,feeCents:4} as const;
const settle={id:"s1",at:3,kind:"official_settlement",position:"p1",outcome:"YES",evidence:"TEST-EVIDENCE"} as const;
describe("paper ledger accounting",()=>{
  it("starts with no balance and no trading results",()=>{
    expect(replayPaperLedger([])).toMatchObject({availableCents:0,realizedPnlCents:0,settledTrades:0,openPositions:0});
  });
  it("reserves purchase cost including fees, then reconciles a winning settlement",()=>{
    expect(replayPaperLedger([credit,fill])).toMatchObject({availableCents:9876,exposureCents:124,feesCents:4,openPositions:1});
    expect(replayPaperLedger([credit,fill,settle])).toMatchObject({availableCents:10076,exposureCents:0,realizedPnlCents:76,settledTrades:1,wins:1});
  });
  it("includes per-contract slippage in reserved cost and realized PnL",()=>{
    const slipped={...fill,slippageCents:2};
    expect(replayPaperLedger([credit,slipped])).toMatchObject({availableCents:9872,exposureCents:128,feesCents:4,slippageCents:4});
    expect(replayPaperLedger([credit,slipped,settle])).toMatchObject({availableCents:10072,realizedPnlCents:72,slippageCents:4});
  });
  it("records losing settlements and virtual debits without counting credits as PnL",()=>{
    expect(replayPaperLedger([credit,fill,{...settle,outcome:"NO"},{id:"d",at:4,kind:"paper_debit",cents:100}])).toMatchObject({availableCents:9776,realizedPnlCents:-124,wins:0,debitedCents:100});
  });
  it("treats exact retries as no-ops but rejects conflicting IDs",()=>{
    expect(replayPaperLedger([credit,fill,settle,credit,settle])).toEqual(replayPaperLedger([credit,fill,settle]));
    expect(()=>replayPaperLedger([credit,{...credit,cents:20000}])).toThrow("Conflicting");
    expect(()=>replayPaperLedger([credit,fill,{...fill,id:"f2"}])).toThrow("Duplicate");
    expect(()=>replayPaperLedger([credit,fill,settle,{...settle,id:"s2"}])).toThrow("already settled");
  });
  it("rejects insufficient funds, invalid amounts, price and unsafe arithmetic",()=>{
    const invalid: PaperEntry[][]=[
      [fill],[credit,{...fill,quantity:100000}],[{...credit,cents:0.1}],[{...credit,cents:NaN}],
      [credit,{...fill,priceCents:100}],[credit,{...fill,feeCents:-1}],
      [credit,{...fill,quantity:Number.MAX_SAFE_INTEGER}],
      [credit,{id:"d",at:2,kind:"paper_debit",cents:10001}],
      [credit,{...fill,at:0}],[credit,settle]
    ];
    for(const entries of invalid)expect(()=>replayPaperLedger(entries)).toThrow();
  });
});
