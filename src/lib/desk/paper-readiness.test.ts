import { describe, expect, it } from "vitest";
import { assessPaperReadiness, type PaperReadinessEvidence } from "./paper-readiness";
const now=Date.UTC(2026,10,28,5);
const evidence:PaperReadinessEvidence={
  asOf:now,observationStart:now-60*86_400_000,observationEnd:now,
  distinctSettledPositions:300,netPnlCents:100,lowerBoundNetReturn:0.001,
  modelBrier:0.2,baselineBrier:0.25,modelValidated:true,completePaperEvidence:true,
  ingestionHealthy:true,settlementsHealthy:true,reconciliationVerified:true,
  reconciliationDiscrepancies:0,unresolvedIntegrityErrors:0
};
describe("paper research qualification (mock evidence only)",()=>{
  it("never enables execution even if every research criterion passes",()=>{
    const result=assessPaperReadiness(evidence,now);
    expect(result.paperQualified).toBe(true);
    expect(result.executionEnabled).toBe(false);
  });
  it("fails closed for absent, stale or future evidence",()=>{
    for(const e of [null,{}, {...evidence,asOf:now-120001},{...evidence,asOf:now+1}])
      expect(assessPaperReadiness(e,now).paperQualified).toBe(false);
    expect(assessPaperReadiness(evidence,NaN).paperQualified).toBe(false);
  });
  it.each([
    {distinctSettledPositions:299},{distinctSettledPositions:300.5},{distinctSettledPositions:Infinity},
    {observationStart:now-60*86_400_000+1},{observationEnd:now+1},
    {netPnlCents:0},{netPnlCents:NaN},{lowerBoundNetReturn:0},
    {modelBrier:0.25},{modelBrier:-1},{baselineBrier:Infinity},{modelValidated:false},
    {completePaperEvidence:false},{ingestionHealthy:false},{settlementsHealthy:false},
    {reconciliationVerified:false},{reconciliationDiscrepancies:1},{unresolvedIntegrityErrors:1},
  ] as Partial<PaperReadinessEvidence>[])("rejects incomplete or adverse evidence: %j",patch=>{
    expect(assessPaperReadiness({...evidence,...patch},now)).toMatchObject({paperQualified:false,executionEnabled:false});
  });
  it("does not accept truthy strings as health evidence",()=>{
    const e={...evidence,ingestionHealthy:"true"} as unknown as PaperReadinessEvidence;
    expect(assessPaperReadiness(e,now).paperQualified).toBe(false);
  });
});
