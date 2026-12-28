import { expect,it } from "vitest";
import { advanceExitStudy, newExitStudy, parseExitStudies, studyBid } from "./practice-exit";
import type { PracticeTrade } from "./practice-trades";
import type { MarketView } from "./types";
const now=1_800_000_000_000;
const trade:PracticeTrade={ticker:"T",asset:"BTC",rules:"hash",start:now-600_000,end:now+300_000,captured:now,side:"YES",price:50,fee:2,allowance:1};
const quote=(bid:number,at=now+1000)=>({ticker:trade.ticker,asset:trade.asset,rulesSha256:trade.rules,windowStart:trade.start,windowEnd:trade.end,mappingVerified:true,status:"active",fetchedAt:at,yesBid:bid,noBid:1-bid} as MarketView);
it("take profit is estimated at observed rounded-down bid, not at trigger price; subtract all costs",()=>{
 const r=advanceExitStudy(trade,newExitStudy(trade),quote(.759),now+1000,true,true);
 expect(r.exit).toMatchObject({trigger:"take_profit",bid:75,fee:2,allowance:1,net:19});
 expect(advanceExitStudy(trade,r,quote(.1,now+2000),now+2000,true,true)).toBe(r);
 expect(parseExitStudies(JSON.stringify([r]),[trade])).toEqual([r]);
 expect(parseExitStudies(JSON.stringify([{...r,exit:{...r.exit,net:999}}]),[trade])).toEqual([]);
});
it("hard stop uses actual bid and shows loss after costs",()=>{
 const r=advanceExitStudy(trade,newExitStudy(trade),quote(.19),now+1000,true,true);
 expect(r.exit).toMatchObject({trigger:"hard_stop",bid:19,fee:2,allowance:1,net:-37});
});
it("normal stop requires two distinct recent quotes; pauses reset confirmation",()=>{
 const first=advanceExitStudy(trade,newExitStudy(trade),quote(.34),now+1000,true,true);
 expect(first.exit).toBeNull();expect(first.breaches).toBe(1);
 expect(advanceExitStudy(trade,first,quote(.34),now+2000,true,true)).toBe(first);
 const second=advanceExitStudy(trade,first,quote(.33,now+2000),now+2000,true,true);
 expect(second.exit?.trigger).toBe("stop_loss");
 expect(advanceExitStudy(trade,first,quote(.33,now+10_000),now+10_000,true,true).exit).toBeNull();
 expect(advanceExitStudy(trade,first,undefined,now+2000,true,true).breaches).toBe(0);
});
it("trailing stop only follows a newly observed high",()=>{
 const high=advanceExitStudy(trade,newExitStudy(trade),quote(.70),now+1000,true,true);
 expect(high.exit).toBeNull();expect(high.highWater).toBe(70);
 expect(advanceExitStudy(trade,high,quote(.56,now+2000),now+2000,true,true).exit?.trigger).toBe("trailing_stop");
});
it("cannot exit on stale or future quote, wrong contract, wrong rules, closed window, disabled monitoring or unverified fees",()=>{
 const start=newExitStudy(trade);
 for(const m of [{...quote(.2),ticker:"other"},{...quote(.2),rulesSha256:"wrong"},{...quote(.2),fetchedAt:now-1000},{...quote(.2),fetchedAt:now+2000},{...quote(.2),status:"closed"},{...quote(.2),yesBid:0}]){
 expect(advanceExitStudy(trade,start,m,now+1000,true,true).exit).toBeNull();
 }
 expect(studyBid(trade,quote(.2),now+6000,true,true)).toBeNull();
 expect(studyBid(trade,quote(.2),now+1000,false,true)).toBeNull();
 expect(studyBid(trade,quote(.2),now+1000,true,false)).toBeNull();
 expect(studyBid(trade,quote(.2),trade.end,true,true)).toBeNull();
});
it("uses the correct NO bid, and refuses protection outside the existing price policy",()=>{
 const no={...trade,side:"NO" as const};
 const m={...quote(.20),noBid:.76};
 expect(advanceExitStudy(no,newExitStudy(no),m,now+1000,true,true).exit?.trigger).toBe("take_profit");
 const low={...trade,price:5};
 expect(advanceExitStudy(low,newExitStudy(low),quote(.01),now+1000,true,true).exit).toBeNull();
});
