import { CRITICAL_FEED_MAX_AGE_SEC, DEFAULT_CONFIG, hasFreshMarketQuote, type ForecastResult, type Guards, type LiveInput } from "./forecast";
import { MAX_FEED_DISAGREEMENT_PCT, hasAgreedPrices } from "./feed-health";
import type { MarketView } from "./types";
import { closedLookbackNote } from "./live-display-diagnostics";
import type { SpotView } from "@/hooks/useSpotFeeds";

/** Presentation order, not the decision engine's gate order. */
export const DISPLAY_FAULT_ORDER = [
  "KALSHI_COOLDOWN","SNAPSHOT_UNAVAILABLE","QUOTE_STALE","CONTRACT_UNVERIFIED","REFERENCE_MISSING","WINDOW_CLOSED",
  "MODEL_INVALID","FEED_STALE","FEED_MISSING","FEED_DISAGREEMENT","CANDLE_LOOKBACK_INCOMPLETE","FEED_EVIDENCE_UNAVAILABLE","FEATURES_INCOMPLETE",
  "MODEL_GUARDS_UNAVAILABLE","MODEL_UNVALIDATED","OUTSIDE_ENTRY_WINDOW","ANOMALY_BLOCK","DRIFT_BLOCK","ACCURACY_BLOCK",
  "FEE_UNVERIFIED","QUOTES_UNUSABLE","EDGE_INSUFFICIENT","PAPER_COST_CAP","PRICE_MISMATCH","TRAINING_STORE_LAG",
] as const;
export type FaultCode = (typeof DISPLAY_FAULT_ORDER)[number] | "NONE";
export type DiagnosticFault = {code: Exclude<FaultCode,"NONE">; message: string};
export function sortObservedFaults(faults: readonly DiagnosticFault[]): DiagnosticFault[] {
  return [...faults].sort((a,b)=>DISPLAY_FAULT_ORDER.indexOf(a.code)-DISPLAY_FAULT_ORDER.indexOf(b.code));
}

type Input = {now:number; cooldownNote:string; healthySnapshot:boolean; market:MarketView|undefined;
  spot:SpotView|undefined; forecast:ForecastResult; guards:Guards|undefined; guardEvidenceAvailable:boolean;
  marketOnly:boolean; live?:LiveInput;};
const valid = (v:number|null|undefined):v is number => typeof v==="number"&&Number.isFinite(v);
const seconds = (ms:number) => (ms/1000).toFixed(3)+"s";
/** Only list observed public faults. The existing engine decides entry and headline;
 * diagnostic conditions do not change the gate, signal, or recorded decision reason. */
export function observedDeskFaults(i:Input):DiagnosticFault[] {
  const out:DiagnosticFault[]=[];
  const add=(code:DiagnosticFault["code"],message:string)=>{out.push({code,message});};
  const m=i.market, f=i.forecast, g=i.guards;
  if(i.cooldownNote) add("KALSHI_COOLDOWN",i.cooldownNote);
  if(!i.healthySnapshot || !m) add("SNAPSHOT_UNAVAILABLE","Current verified market snapshot unavailable.");
  if(m && !hasFreshMarketQuote(m.fetchedAt,i.now)){
    const age=i.now-m.fetchedAt;
    add("QUOTE_STALE",Number.isFinite(age)&&age>=0 ? "Quote "+seconds(age)+" old; limit "+CRITICAL_FEED_MAX_AGE_SEC+"s." : "Quote timestamp unavailable or invalid.");
  }
  if(m && (!m.mappingVerified || !m.yesDirection || !valid(m.windowStart)||!valid(m.windowEnd)||m.windowEnd-m.windowStart!==900000||m.windowStart>i.now)) add("CONTRACT_UNVERIFIED","Current 15-minute contract identity or YES/NO mapping not verified.");
  if(m && (!valid(m.reference)||m.reference<=0)) add("REFERENCE_MISSING","Verified target price unavailable.");
  if(m && (m.windowEnd<=i.now || !["open","active"].includes(m.status))) add("WINDOW_CLOSED","Contract not open for its current window.");
  if(!i.marketOnly){
    if(g?.modelRejected || (f.gate==="validation"&&/invalid/i.test(f.reason))) add("MODEL_INVALID","Stored model parameters or calibration did not pass integrity checks.");
    if(i.spot){
      for(const venue of ["coinbase","kraken"] as const){
        const source=i.spot.sources.find(v=>v.source===venue);
        const name=venue==="coinbase"?"Coinbase":"Kraken";
        if(!source) add("FEED_MISSING",name+" has no recorded valid event; "+i.spot.feedsLive+"/"+i.spot.feedsTotal+" venues live.");
        else if(!source.live){
          const age=source.ageMs+(source.latencyMs??NaN);
          add("FEED_STALE",name+(Number.isFinite(age)&&age>=0? " event "+seconds(age)+" old or unverified; limit "+CRITICAL_FEED_MAX_AGE_SEC+"s.":" event freshness unavailable."));
        }
      }
      if(valid(i.spot.spreadPct)&&i.spot.spreadPct>=MAX_FEED_DISAGREEMENT_PCT&&!hasAgreedPrices(i.spot.spreadPct)) add("FEED_DISAGREEMENT","Venue spread "+i.spot.spreadPct.toFixed(3)+"%; must be below "+MAX_FEED_DISAGREEMENT_PCT+"%.");
    }
    const lookback = closedLookbackNote(i.live);
    if (lookback) add("CANDLE_LOOKBACK_INCOMPLETE",lookback);
    if(f.gate==="feed" && !out.some(x=>["FEED_STALE","FEED_MISSING","FEED_DISAGREEMENT","CANDLE_LOOKBACK_INCOMPLETE","QUOTE_STALE"].includes(x.code))) add("FEED_EVIDENCE_UNAVAILABLE","Required exchange or feature evidence did not pass the recorded feed check; additional cause unverified.");
    if(f.gate==="features") add("FEATURES_INCOMPLETE",f.reason);
    if(!i.guardEvidenceAvailable) add("MODEL_GUARDS_UNAVAILABLE","Current validation and safeguard evidence unavailable.");
    else if(g&&!g.modelRejected && (!g.model || !g.model.validated || g.model.status!=="current_production")) add("MODEL_UNVALIDATED","No current validated model; eligible validation count must come from recorded validation evidence.");
    if(m && valid(m.windowEnd) && m.windowEnd>i.now && (f.secondsLeft>DEFAULT_CONFIG.targetMaxSec || (f.secondsLeft>0&&f.secondsLeft<DEFAULT_CONFIG.targetMinSec))) add("OUTSIDE_ENTRY_WINDOW","Remaining "+f.secondsLeft.toFixed(1)+"s; entry window "+DEFAULT_CONFIG.targetMinSec+"–"+DEFAULT_CONFIG.targetMaxSec+"s.");
    if(g?.blockingError) add("ANOMALY_BLOCK","A data-integrity safeguard is active.");
    if(g?.driftAlert) add("DRIFT_BLOCK","A model-drift safeguard is active.");
    if(g?.accuracyBreaker) add("ACCURACY_BLOCK","A recent-accuracy safeguard is active.");
    if(i.guardEvidenceAvailable&&g&&!g.feeVerified) add("FEE_UNVERIFIED","Current fee schedule not verified.");
    if(f.gate==="quotes" && !(i.guardEvidenceAvailable&&g&&!g.feeVerified)) add("QUOTES_UNUSABLE",f.reason);
    if(f.gate==="edge") add("EDGE_INSUFFICIENT",f.reason);
    if(m&&f.side){
      const ask=f.side==="YES"?m.yesAsk:m.noAsk, cost=f.side==="YES"?f.yesCost:f.noCost, fee=f.side==="YES"?f.yesFee:f.noFee;
      if(valid(ask)&&valid(cost)&&Math.abs(ask-cost)>1e-9) add("PRICE_MISMATCH","Modeled cost does not match observed ask.");
      if(valid(ask)&&valid(fee)&&valid(f.extraCost)&&ask+fee+f.extraCost>1+Number.EPSILON) add("PAPER_COST_CAP","Estimated all-in cost $"+(ask+fee+f.extraCost).toFixed(4)+" exceeds the $1 paper cap.");
    }
  }
  return sortObservedFaults(out);
}
