import { describe, it, expect } from "vitest";
import { runIngestionJobs } from "./ingestion-pool";
import { requestOutcome, ingestionHealth } from "./ingestion-health";

describe("Kraken historical isolation", () => {
  it("runs Kraken and Kalshi during Coinbase cooldown without reordering results", async () => {
    const jobs = [{kind:"cb" as const},{kind:"kr" as const},{kind:"kw" as const}];
    const results = await runIngestionJobs(jobs, async job => job.kind, "cooldown");
    expect(results.map(r => r.status)).toEqual(["rejected","fulfilled","fulfilled"]);
    expect(results[1]).toEqual({status:"fulfilled",value:"kr"});
    expect(results[2]).toEqual({status:"fulfilled",value:"kw"});
  });
  it("does not treat Kraken persistence as Coinbase freshness or validation", () => {
    const outcome = requestOutcome({kind:"kr",asset:"BTC"},{status:"fulfilled",value:61});
    expect(outcome.provider).toBe("kraken");
    expect(ingestionHealth(["BTC"],[outcome],null,Date.now()).healthy).toBe(false);
  });
});
