import {checkpointMissEvents, lateSettlementEvents, pendingSettlementEvents} from "./health-alert-events";
import {iso, type Admin} from "./server/admin";

/** A failed query reports unavailable evidence, not a healthy check. */
export async function loadHealthAlertEvents(admin:Admin,now=Date.now()){
  const signal=AbortSignal.timeout(1800);
  const [miss,oracle,pending]=await Promise.all([
    admin.from("records").select("kind,minute,asset,missed,scheduled_at").eq("kind","prediction")
      .in("asset",["BTC","ETH","SOL","XRP","DOGE"]).gte("scheduled_at",iso(now-6*3_600_000))
      .lte("scheduled_at",iso(now)).order("scheduled_at",{ascending:false}).limit(600).abortSignal(signal),
    admin.from("oracle_audit").select("ticker,received_at,result,rules_sha256,response")
      .gte("received_at",iso(now-3_600_000)).lte("received_at",iso(now))
      .order("received_at",{ascending:false}).limit(300).abortSignal(signal),
    admin.from("records").select("ticker,asset,window_end,official_result,rules_sha256")
      .eq("official_result","PENDING").gte("window_end",iso(now-900000)).lt("window_end",iso(now-120000)).limit(200).abortSignal(signal),
  ]);
  const unavailable=[
    ...(miss.error || !miss.data || miss.data.length===600?["checkpoints"]:[]),
    ...(oracle.error || !oracle.data || oracle.data.length===300?["settlement"]:[]),
    ...(pending.error || !pending.data || pending.data.length===200?["pending_settlements"]:[]),
  ];
  return {unavailable,events:[
    ...(!unavailable.includes("checkpoints")?checkpointMissEvents(miss.data??[],now):[]),
    ...(!unavailable.includes("settlement")?lateSettlementEvents(oracle.data??[],now):[]),
    ...(!unavailable.includes("pending_settlements")?pendingSettlementEvents(pending.data??[],now):[]),
  ]};
}
