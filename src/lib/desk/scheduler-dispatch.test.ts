import { describe, expect, it, vi } from "vitest";
import { dispatchScheduledWorker, WORKER_URL } from "../../../ops/scheduler/worker";

const env = { LOVABLE_CRON_SECRET: "synthetic-test-secret" };
const reply = (status: string, http = 200) => new Response(JSON.stringify({ status }), { status: http });
describe("independent scheduler dispatch", () => {
  it("posts only to the fixed authenticated endpoint and accepts confirmed completion", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(reply("ok"));
    await expect(dispatchScheduledWorker(env, request)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(WORKER_URL, expect.objectContaining({
      method: "POST", headers: { Authorization: "Bearer synthetic-test-secret", Accept: "application/json" }, redirect: "error",
    }));
  });
  it.each([{}, { LOVABLE_CRON_SECRET: "bad token" }, { LOVABLE_CRON_SECRET: "" }])("fails closed without a valid credential", async (badEnv) => {
    const request = vi.fn<typeof fetch>();
    await expect(dispatchScheduledWorker(badEnv, request)).rejects.toThrow("Scheduler credential unavailable or invalid");
    expect(request).not.toHaveBeenCalled();
  });
  it.each([207, 401, 500, 302])("rejects non-success HTTP %s", async (http) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(reply("partial", http));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(`Scheduled worker returned HTTP ${http}`);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("distinguishes a busy lease from completion", async () => {
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(reply("busy")))).rejects.toThrow("lease busy");
  });
  it("rejects unexpected or malformed success bodies", async () => {
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(reply("unknown")))).rejects.toThrow("did not confirm completion");
    await expect(dispatchScheduledWorker(env, vi.fn<typeof fetch>().mockResolvedValue(new Response("bad")))).rejects.toThrow("invalid JSON");
  });
  it("does not reveal transport error details or retry", async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error("private details"));
    await expect(dispatchScheduledWorker(env, request)).rejects.toThrow(/^Scheduled worker request failed$/);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
