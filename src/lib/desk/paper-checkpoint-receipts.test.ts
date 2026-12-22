import {expect,it} from "vitest";
import {hasCompletePaperReceipts} from "./paper-checkpoint-receipts.server";
import {ASSETS} from "./assets";
const assets=ASSETS.filter(a=>a.kind==="crypto").map(a=>a.id);
const now=Date.parse("2026-12-22T08:12:33Z");
const rows=assets.flatMap(asset=>[3,6,9,11,12].map(minute=>({asset,minute,kind:minute===11?"paper":"prediction"})));
it("skips ordinary fallback only for a complete durable grid across all five assets",()=>{
 expect(hasCompletePaperReceipts(now,rows)).toBe(true);
 expect(hasCompletePaperReceipts(now,rows.slice(1))).toBe(false);
 expect(hasCompletePaperReceipts(now,[...rows,rows[0]!])).toBe(false);
 expect(hasCompletePaperReceipts(now,rows.filter(r=>r.minute!==11))).toBe(false);
});
it("does not skip minute-11 paper and benchmark work",()=>{
 expect(hasCompletePaperReceipts(now-60000,rows)).toBe(false);
});
it("can skip a complete first mark without waiting for future slots",()=>{
 expect(hasCompletePaperReceipts(now-9*60000,rows.filter(r=>r.minute===3))).toBe(true);
 expect(hasCompletePaperReceipts(now-9*60000,rows.filter(r=>r.minute===6))).toBe(false);
});
