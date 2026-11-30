import { beforeEach, describe, expect, it, vi } from "vitest";
import { reserveAssistantQuota } from "@/lib/assistant/quota.server";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc } }));
beforeEach(() => rpc.mockReset());

describe("paid assistant quota", () => {
  it("reserves against the authenticated subject", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await reserveAssistantQuota("user-1")).toBe("allowed");
    expect(rpc).toHaveBeenCalledWith("reserve_assistant_quota", { p_subject: "user-1" });
  });
  it("denies exhausted quota", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await reserveAssistantQuota("user-1")).toBe("limited");
  });
  it("fails closed if the quota backend fails", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "unavailable" } });
    rpc.mockRejectedValueOnce(new Error("unavailable"));
    expect(await reserveAssistantQuota("user-1")).toBe("unavailable");
    expect(await reserveAssistantQuota("user-1")).toBe("unavailable");
  });
});
