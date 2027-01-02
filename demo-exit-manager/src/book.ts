/** Offline synthetic order-book only. No market or exchange connection. */
export type Level = Readonly<{ cents: number; units: number }>;
export type Snapshot = Readonly<{ sequence: number; at: number; levels: readonly Level[] }>;
const validTime = (n:number) => Number.isSafeInteger(n) && n >= 0;
function validLevel(l: Level): boolean {
  return Number.isSafeInteger(l.cents) && l.cents > 0 && l.cents < 100 &&
    Number.isSafeInteger(l.units) && l.units >= 0 && l.units <= 1_000_000;
}
export class OfflineBook {
  private levels = new Map<number,number>();
  private seq: number|null = null;
  private at = 0;
  private synced = false;
  snapshot(s: Snapshot): boolean {
    if (!validTime(s.at) || !validTime(s.sequence) || s.levels.some(l=>!validLevel(l)) ||
        new Set(s.levels.map(l=>l.cents)).size!==s.levels.length) {this.disconnect();return false;}
    this.levels=new Map(s.levels.filter(l=>l.units>0).map(l=>[l.cents,l.units]));
    this.seq=s.sequence; this.at=s.at; this.synced=true; return true;
  }
  update(sequence:number, at:number, level:Level):boolean {
    if(!this.synced || this.seq===null || sequence!==this.seq+1 || !validTime(at) ||
      at<this.at || !validLevel(level)){this.disconnect(); return false;}
    if(level.units===0)this.levels.delete(level.cents);else this.levels.set(level.cents,level.units);
    this.seq=sequence;this.at=at;return true;
  }
  disconnect(){this.synced=false;this.levels.clear();this.seq=null;}
  depth(now:number,units:number):{levels:Level[]; units:number; gross:number; floor:number}|null {
    if(!this.synced||!validTime(now)||now<this.at||now-this.at>4000||
       !Number.isSafeInteger(units)||units<=0||units>1_000_000)return null;
    let remaining=units;const levels:Level[]=[];
    for(const [cents,available] of [...this.levels].sort((a,b)=>b[0]-a[0])){
      const take=Math.min(available,remaining);if(take>0)levels.push({cents,units:take});
      remaining-=take;if(remaining===0)break;
    }
    const last=levels.at(-1);if(!last)return null;
    return {levels,units:units-remaining,gross:levels.reduce((sum,l)=>sum+l.cents*l.units/10000,0),floor:last.cents/100};
  }
}
