import { describe, expect, it } from "vitest";
import { completeTrainingRows } from "./training-read-integrity";
const ok = (value: number[]): PromiseFulfilledResult<number[]> => ({ status: "fulfilled", value });
const bad: PromiseRejectedResult = { status: "rejected", reason: new Error("failed") };
const read = (pages: PromiseSettledResult<number[]>[], n: number) => completeTrainingRows(pages, n, 2, x => x);
describe("complete historical training reads", () => {
  it("preserves complete ordered rows and permits genuinely empty history", () => {
    expect(read([ok([1, 2]), ok([3])], 3)).toEqual([1, 2, 3]);
    expect(read([], 0)).toEqual([]);
  });
  it("rejects a failed, missing, short or excessive page", () => {
    expect(() => read([ok([1, 2]), bad], 3)).toThrow();
    expect(() => read([ok([1, 2])], 3)).toThrow();
    expect(() => read([ok([1]), ok([3])], 3)).toThrow();
    expect(() => read([ok([1, 2]), ok([3, 4])], 3)).toThrow();
  });
  it("rejects duplicate, unordered or invalid timestamps", () => {
    expect(() => read([ok([1, 2]), ok([2])], 3)).toThrow();
    expect(() => read([ok([2, 1])], 2)).toThrow();
    expect(() => read([ok([NaN])], 1)).toThrow();
  });
});
