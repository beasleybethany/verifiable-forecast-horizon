import { expect, it } from "vitest";
import { paperHealth, paperHealthReadout } from "./paper-health";
const now = Date.parse("2026-12-21T03:00:00Z");
const at = (mins: number) => new Date(now - mins * 60_000).toISOString();
const row = { started_at: at(6), finished_at: at(5.9), ok: true };
it("uses each current stage’s cadence rather than the old checkpoint’s 3-minute timeout", () => {
  expect(paperHealth("spot_ingest", row, now).status).toBe("stale");
  expect(paperHealth("paper_checkpoint", row, now).status).toBe("healthy");
  expect(paperHealth("paper_settle", row, now).status).toBe("healthy");
});
it("distinguishes failed, running and absent runs without exposing extra fields", () => {
  expect(paperHealth("paper_settle", { ...row, ok: false }, now)).toEqual({
    stage: "paper_settle", startedAt: row.started_at, finishedAt: row.finished_at, status: "failed",
  });
  expect(paperHealth("paper_checkpoint", { ...row, ok: null, finished_at: null }, now).status).toBe("running");
  expect(paperHealth("spot_ingest", null, now).status).toBe("never-recorded");
});

it("does not mark the once-per-window benchmark stale after six minutes",()=>{
  expect(paperHealth("paper_favorite_capture",row,now).status).toBe("healthy");
  expect(paperHealth("paper_favorite_capture",row,now+13*60_000).status).toBe("stale");
  expect(paperHealth("paper_favorite_settle",row,NaN).status).toBe("unavailable");
});

it("keeps a recent quote limit visible after a later successful worker receipt",()=>{
  const recovered = {...row,started_at:at(1),finished_at:at(.9),error:null};
  const limited = {...row,ok:false,error:"Kalshi batch: Kalshi HTTP 429 (public reads temporarily deferred); private diagnostic details"};
  expect(paperHealthReadout("paper_checkpoint",[recovered,limited],now)).toEqual({
    stage:"paper_checkpoint",status:"healthy",startedAt:recovered.started_at,finishedAt:recovered.finished_at,
    recentFailure:{code:"kalshi-rate-limit",finishedAt:limited.finished_at},
  });
});

it("exposes only a fixed reason code, ignores stale or invalid history, and does not mislabel spot failures",()=>{
  const raw = {...row,ok:false,error:"internal provider details, tokens, and URLs"};
  const future = {...raw,finished_at:new Date(now+1).toISOString()};
  const old = {...raw,started_at:at(40),finished_at:at(39)};
  expect(paperHealthReadout("paper_settle",[raw],now).recentFailure).toEqual({code:"unknown",finishedAt:raw.finished_at});
  expect(JSON.stringify(paperHealthReadout("paper_settle",[raw],now))).not.toContain(raw.error);
  expect(paperHealthReadout("paper_settle",[future,raw],now)).toMatchObject({status:"unavailable"});
  expect(paperHealthReadout("paper_settle",[old],now).recentFailure).toBeUndefined();
  expect(paperHealthReadout("spot_ingest",[{...raw,error:"Kalshi HTTP 429"}],now).recentFailure?.code).toBe("unknown");
});

it.each([
  ["Precise run started after the checkpoint grace period","capture-window-expired"],
  ["No active Kalshi crypto contracts","no-active-market"],
  ["Paper capture incomplete; unusable contracts were not entered","capture-incomplete"],
] as const)("classifies %s without using raw error text as the public message",(error,code)=>{
  expect(paperHealthReadout("paper_checkpoint",[{...row,ok:false,error}],now).recentFailure?.code).toBe(code);
});

it.each([
  ["spot_ingest","Spot candle ingestion did not pass freshness and integrity checks","spot-ingestion-integrity"],
  ["paper_settle","Official settlement did not pass integrity checks","settlement-integrity"],
  ["paper_checkpoint","records insert: private DB error","checkpoint-storage"],
] as const)("classifies evidence-specific worker failures for %s",(stage,error,code)=>{
  const result=paperHealthReadout(stage,[{...row,ok:false,error}],now);
  expect(result.recentFailure?.code).toBe(code);
  expect(JSON.stringify(result)).not.toContain(error);
});
it("does not infer a timeout or network cause from the candle integrity failure",()=>{
  expect(paperHealthReadout("spot_ingest",[{...row,ok:false,error:"unrecognized provider problem"}],now).recentFailure?.code).toBe("unknown");
});
