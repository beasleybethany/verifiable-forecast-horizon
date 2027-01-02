import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), run: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/integrations/supabase/cron-auth", () => ({ authenticateCronRequest: mocks.authenticate }));
vi.mock("@/lib/desk/worker.server", () => ({ runDeskWorker: mocks.run }));
import { Route } from "@/routes/api.worker";

const handle = (Route as unknown as { server: { handlers: { POST: (ctx:{request:Request}) => Promise<Response> } } }).server.handlers.POST;
const target = Date.parse("2027-01-02T11:06:00Z");
const rejection = { reason: "grace_expired", targetAt:target, observedAt:target+5001, ageMs:5001, graceMs:5000 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authenticate.mockResolvedValue(null);
  mocks.run.mockResolvedValue({status:"missed",scope:"precise",startedAt:target+5001,tasks:[],preciseTiming:rejection});
  vi.spyOn(Date,"now").mockReturnValue(target+650);
});
afterEach(() => vi.restoreAllMocks());

describe("authenticated precise rejection evidence", () => {
  it("logs only classified timing and keeps the original fail-closed response", async () => {
    const warn = vi.spyOn(console,"warn").mockImplementation(()=>{});
    const response = await handle({request:new Request("https://example.invalid/api/worker?mode=precise&target="+target,{method:"POST",headers:{authorization:"Bearer test-only-secret"}})});
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.run).toHaveBeenCalledWith("scheduled-http-paper","precise",target);
    expect(await response.json()).toMatchObject({status:"missed",scope:"precise",tasks:[],preciseTiming:rejection});
    expect(warn).toHaveBeenCalledTimes(1);
    const event=JSON.parse(String(warn.mock.calls[0]?.[0]));
    expect(event).toEqual({event:"horizon_precise_checkpoint_rejected",phase:"worker_entry",
      ...rejection,routeReceivedAt:target+650,routeAgeMs:650,authenticationMs:expect.any(Number),workerImportMs:expect.any(Number)});
    expect(JSON.stringify(event)).not.toContain("test-only-secret");
  });
  it("never logs timing for an unauthorized request",async()=>{
    mocks.authenticate.mockResolvedValueOnce(Response.json({status:"unauthorized"},{status:401}));
    const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
    const response=await handle({request:new Request("https://example.invalid/api/worker?mode=precise&target="+target,{method:"POST"})});
    expect(response.status).toBe(401);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
  it("keeps a timely successful run silent",async()=>{
    mocks.run.mockResolvedValueOnce({status:"ok",scope:"precise",startedAt:target+1000, tasks:[]});
    const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
    const response=await handle({request:new Request("https://example.invalid/api/worker?mode=precise&target="+target,{method:"POST"})});
    expect(response.status).toBe(200);
    expect(warn).not.toHaveBeenCalled();
  });
  it.each(["mode=precise&target=bad","mode=full","mode=paper&target="+target])("does not log or call worker for invalid authenticated parameters %s",async(params)=>{
    const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
    const response=await handle({request:new Request("https://example.invalid/api/worker?"+params,{method:"POST"})});
    expect(response.status).toBe(400);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

});
