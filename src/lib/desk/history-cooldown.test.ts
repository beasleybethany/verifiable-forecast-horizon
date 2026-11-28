import { describe, expect, it } from "vitest";
import { cooldownDeadline, persistedCooldown, HISTORY_COOLDOWN_MS } from "./history-cooldown";
import { runIngestionJobs } from "./ingestion-pool";
const at = Date.UTC(2026,10,28,5);
describe("persistent history throttling", () => {
  it("uses a minimum five-minute cooldown and honors a longer Retry-After", () => {
    expect(cooldownDeadline(null,at)).toBe(at+HISTORY_COOLDOWN_MS);
    expect(cooldownDeadline("2",at)).toBe(at+HISTORY_COOLDOWN_MS);
    expect(cooldownDeadline("600",at)).toBe(at+600_000);
    expect(cooldownDeadline(new Date(at+900_000).toUTCString(),at)).toBe(at+900_000);
    expect(cooldownDeadline("invalid",at)).toBe(at+HISTORY_COOLDOWN_MS);
  });
  it("restores the actual deadline without extending it on subsequent reads", () => {
    const row={status:"open",last_seen:new Date(at).toISOString(),evidence:{until:at+600_000}};
    expect(persistedCooldown(row)).toBe(at+600_000);
    expect(persistedCooldown({...row,status:"resolved"})).toBe(0);
    expect(persistedCooldown({...row,evidence:null})).toBe(at+HISTORY_COOLDOWN_MS);
    expect(()=>persistedCooldown({...row,evidence:null,last_seen:"invalid"})).toThrow();
    expect(persistedCooldown(null)).toBe(0);
  });
  it("makes no Coinbase calls during cooldown and still collects Kalshi settlements", async () => {
    const jobs=[{kind:"cb" as const,id:1},{kind:"kw" as const,id:2},{kind:"cb" as const,id:3}];
    const called:number[]=[];
    const result=await runIngestionJobs(jobs,async j=>{called.push(j.id);return j.id;},"Persisted cooldown");
    expect(called).toEqual([2]);
    expect(result.map(r=>r.status)).toEqual(["rejected","fulfilled","rejected"]);
  });
});
