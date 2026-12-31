import { afterEach, expect, it, vi } from "vitest";
import { consumeLastCapturedError, runWithErrorCapture } from "./error-capture";

afterEach(() => vi.useRealTimers());

it("does not lose or mix errors from overlapping asynchronous SSR requests", async () => {
  let resume!: () => void;
  const blocked = new Promise<void>(resolve => { resume = resolve; });
  const aborted = new Error("aborted");
  const genuine = new Error("database failure");
  const first = runWithErrorCapture(async () => {
    console.error(aborted);
    await blocked;
    return consumeLastCapturedError();
  });
  const second = runWithErrorCapture(async () => {
    console.error(genuine);
    return consumeLastCapturedError();
  });
  expect(await second).toBe(genuine);
  resume();
  expect(await first).toBe(aborted);
});

it("does not attribute a background or earlier request error to a new request", () => {
  console.error(new Error("background"));
  expect(consumeLastCapturedError()).toBeUndefined();
  runWithErrorCapture(() => console.error(new Error("earlier request")));
  expect(runWithErrorCapture(() => consumeLastCapturedError())).toBeUndefined();
});

it("consumes its own error once and expires outdated captures", () => {
  vi.useFakeTimers();
  runWithErrorCapture(() => {
    const original = new Error("genuine SSR failure");
    console.error(original);
    expect(consumeLastCapturedError()).toBe(original);
    expect(consumeLastCapturedError()).toBeUndefined();
    console.error(original);
    vi.advanceTimersByTime(5001);
    expect(consumeLastCapturedError()).toBeUndefined();
  });
});
