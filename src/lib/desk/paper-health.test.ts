import { expect, it } from "vitest";
import { paperHealth } from "./paper-health";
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
