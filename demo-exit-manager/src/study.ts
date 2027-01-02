import { OfflineBook, type Level } from "./book.ts";
import { pathToFileURL } from "node:url";
export type Observation = { id:string; now:number; units:number; capital:number; feeMultiplier:number; probability?:{value:number;at:number;provenance:"SIMULATED"} };
export type StudyResult = {id:string;provenance:"SIMULATED";reason:string;gross:number|null;fee:number|null;net:number|null;coverage:number|null;expectedHold:number|null};
/** Units represent hundredths of a synthetic contract; cents price grid is illustrative.
 * This is not an executable order or verified venue fee schedule. */
export function illustrativeFee(levels:readonly Level[],multiplier:number):number{
 if(!Number.isFinite(multiplier)||multiplier<0||multiplier>10)throw Error("Invalid illustrative multiplier");
 const scaledMultiplier=Math.round(multiplier*10000);
 if(Math.abs(multiplier-scaledMultiplier/10000)>1e-12)throw Error("Multiplier must use four decimal places");
 const numerator=levels.reduce((sum,l)=>{
  if(!Number.isSafeInteger(l.units)||l.units<=0||!Number.isSafeInteger(l.cents)||l.cents<=0||l.cents>=100)throw Error("Invalid level");
  return sum+7n*BigInt(scaledMultiplier)*BigInt(l.units)*BigInt(l.cents)*BigInt(100-l.cents);
 },0n);
 return Number((numerator+99999999n)/100000000n)/10000;
}
export class StudyJournal {
 private rows=new Map<string,StudyResult>();
 evaluate(book:OfflineBook,o:Observation):StudyResult{
  if(!o.id||!Number.isSafeInteger(o.units)||o.units<=0||!Number.isFinite(o.capital)||o.capital<0)throw Error("Invalid fixture");
  const old=this.rows.get(o.id);if(old)return structuredClone(old);
  const d=book.depth(o.now,o.units);
  const p=o.probability;
  const expectedHold=p&&p.provenance==="SIMULATED"&&Number.isFinite(p.value)&&p.value>=0&&p.value<=1&&Number.isSafeInteger(p.at)&&o.now>=p.at&&o.now-p.at<=4000?p.value*o.units/100:null;
  const fee=d?illustrativeFee(d.levels,o.feeMultiplier):null;
  const row:StudyResult={id:o.id,provenance:"SIMULATED",reason:!d?"NO_USABLE_BOOK":d.units<o.units?"PARTIAL_DEPTH_ONLY":"FULL_DEPTH_OBSERVED",gross:d?.gross??null,fee,net:d&&fee!==null?d.gross-fee:null,coverage:d?d.units/o.units:null,expectedHold};
  this.rows.set(o.id,row);return structuredClone(row);
 }
 export():string{return [...this.rows.values()].map(r=>JSON.stringify(r)).join("\n");}
 static restore(raw:string):StudyJournal{
   const journal=new StudyJournal();
   for(const line of raw.split("\n").filter(Boolean)){
    const row=JSON.parse(line) as StudyResult;
    if(!row.id||row.provenance!=="SIMULATED"||journal.rows.has(row.id)||
       !["NO_USABLE_BOOK","PARTIAL_DEPTH_ONLY","FULL_DEPTH_OBSERVED"].includes(row.reason)||
       [row.gross,row.fee,row.net,row.coverage,row.expectedHold].some(x=>x!==null&&!Number.isFinite(x)))throw Error("Invalid journal");
    journal.rows.set(row.id,row);
   }
   return journal;
 }
}
export function runStudy(rounds=100):StudyJournal{
 const journal=new StudyJournal();
 for(let i=0;i<rounds;i++){
  const book=new OfflineBook(); const now=10000+i*1000;
  book.snapshot({sequence:1,at:now,levels:[{cents:60,units:300},{cents:50,units:400}]});
  if(i%10===0)book.update(3,now,{cents:60,units:100});
  journal.evaluate(book,{id:"synthetic-"+i,now,units:500,capital:2.6,feeMultiplier:1});
 }
 return journal;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(runStudy().export());
