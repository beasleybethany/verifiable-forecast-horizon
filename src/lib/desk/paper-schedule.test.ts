import { expect, it } from "vitest";
import { isPreciseCheckpointRequest, paperSchedule, preciseCheckpointRejection } from "./paper-schedule";

it("runs capture only at canonical checkpoints and the minute-11 paper decision; settlement is separate", () => {
  const start = Date.parse("2026-12-21T02:00:00Z");
  for (let i = 0; i < 60; i++) {
    expect(paperSchedule(start + i * 60_000 + 1000)).toEqual({
      capture: [3, 6, 9, 11, 12].includes(i % 15),
      settle: [0, 5, 10].includes(i % 15),
      favorite: i % 15 === 11,
    });
  }
});

it("accepts only real forecast marks in the original capture window", () => {
  const target = Date.parse("2026-12-21T03:18:00Z");
  for (const t of [target, target + 1, target + 5000]) expect(isPreciseCheckpointRequest(target, t)).toBe(true);
  for (const t of [target - 1, target + 5001, target + 33_000]) expect(isPreciseCheckpointRequest(target, t)).toBe(false);
  expect(isPreciseCheckpointRequest(target + 1000, target + 1000)).toBe(false);
  expect(isPreciseCheckpointRequest(target + 8 * 60_000, target + 8 * 60_000)).toBe(false);
});


it("classifies rejected timing without broadening the existing mark and grace predicate",()=>{
  const start=Date.parse("2027-01-02T11:00:00Z");
  for(let minute=0;minute<60;minute++){
    const target=start+minute*60_000;
    for(const age of [-1,0,1,4999,5000,5001,33000]){
      const expected=[3,6,9,12].includes(minute%15)&&age>=0&&age<=5000;
      const rejection=preciseCheckpointRejection(target,target+age);
      expect(rejection===null).toBe(expected);
      expect(isPreciseCheckpointRequest(target,target+age)).toBe(expected);
      if(rejection) expect(rejection).toEqual({reason:![3,6,9,12].includes(minute%15)?"noncanonical_mark":age<0?"too_early":"grace_expired",targetAt:target,observedAt:target+age,ageMs:age,graceMs:5000});
    }
  }
});
it.each([NaN, Infinity, -1, 1.5])("sanitizes invalid target %s", target=>{
  const now=Date.parse("2027-01-02T11:03:00Z");
  expect(preciseCheckpointRejection(target,now)).toEqual({reason:"invalid_target",targetAt:null,observedAt:now,ageMs:null,graceMs:5000});
});
it.each([NaN,Infinity,-Infinity])("sanitizes invalid worker clock %s",now=>{
  const target=Date.parse("2027-01-02T11:03:00Z");
  expect(preciseCheckpointRejection(target,now)).toEqual({reason:"invalid_clock",targetAt:target,observedAt:null,ageMs:null,graceMs:5000});
});
