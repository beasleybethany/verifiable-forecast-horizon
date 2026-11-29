import { describe,expect,it } from "vitest";
import {isConfiguredOwner,ownerResearchStatus} from "./owner-research";
const owner="11111111-2222-4333-8444-555555555555";
describe("owner research authorization",()=>{
  it("denies missing and malformed identity or configuration",()=>{
    for(const [subject,config] of [[null,owner],[owner,undefined],["admin","admin"],["",owner],[owner,owner+" "],["22222222-2222-4333-8444-555555555555",owner]]){
      expect(isConfiguredOwner(subject,config)).toBe(false);
      expect(()=>ownerResearchStatus(subject,config)).toThrow("Owner access required");
    }
  });
  it("only returns read-only locked status for the configured verified subject",()=>{
    expect(ownerResearchStatus(owner,owner)).toEqual({mode:"Off",demoAvailable:false,liveAvailable:false,executionEnabled:false,accountAvailable:false});
  });
});
