import { afterEach, describe, expect, it, vi } from "vitest";
import { trackWorkerDrain } from "./worker-drain";
import configureWorkerDrain from "./worker-drain.node";

afterEach(()=>vi.unstubAllEnvs());
describe("authenticated worker shutdown tracking",()=>{
 it("tracks the same pending work while preserving its result",async()=>{
  let finish!:(value:string)=>void;
  const original=new Promise<string>(resolve=>{finish=resolve;});
  const waitUntil=vi.fn();
  const request=Object.assign(new Request("https://test.invalid/api/worker"),{waitUntil});
  const tracked=trackWorkerDrain(request,original);
  expect(tracked).toBe(original);
  expect(waitUntil).toHaveBeenCalledTimes(1);
  let drained=false;
  const drain=waitUntil.mock.calls[0]![0] as Promise<void>;
  void drain.then(()=>{drained=true;});
  await Promise.resolve();expect(drained).toBe(false);
  finish("done");await drain;expect(await tracked).toBe("done");expect(drained).toBe(true);
 });
 it("preserves the original failure and settles the optional drain hook",async()=>{
  const waitUntil=vi.fn();
  const error=Error("worker failed");
  const request=Object.assign(new Request("https://test.invalid/api/worker"),{waitUntil});
  const work=Promise.reject(error);
  await expect(trackWorkerDrain(request,work)).rejects.toBe(error);
  await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
 });
 it("does not require host support or let a hook failure hide the worker result",async()=>{
  const work=Promise.resolve("done");
  expect(await trackWorkerDrain(new Request("https://test.invalid"),work)).toBe("done");
  const waitUntil=()=>{throw Error("host hook unavailable");};
  expect(await trackWorkerDrain(Object.assign(new Request("https://test.invalid"),{waitUntil}),work)).toBe("done");
 });
 it("sets a bounded node default without overriding host settings",()=>{
  vi.stubEnv("SERVER_SHUTDOWN_TIMEOUT",undefined);
  configureWorkerDrain();expect(process.env["SERVER_SHUTDOWN_TIMEOUT"]).toBe("25");
  vi.stubEnv("SERVER_SHUTDOWN_TIMEOUT","10");
  configureWorkerDrain();expect(process.env["SERVER_SHUTDOWN_TIMEOUT"]).toBe("10");
 });
});
