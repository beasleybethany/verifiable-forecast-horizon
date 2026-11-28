import { describe, expect, it, vi } from "vitest";
import { persistFencedSettlements } from "./settlement-persistence.server";
import type { Admin } from "./server/admin";
const updates = [{ id: "synthetic" }], audits = [{ ticker: "synthetic" }], windows = [{ ticker: "synthetic" }];
const mock = (data: unknown, error: unknown = null) => {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { admin: { rpc } as unknown as Admin, rpc };
};
describe("atomic settlement persistence", () => {
  it.each([0,1])("returns actual settled count %s", async (n) => {
    const { admin, rpc } = mock(n);
    await expect(persistFencedSettlements(admin,"owner",updates,audits,windows)).resolves.toBe(n);
    expect(rpc).toHaveBeenCalledWith("persist_worker_settlements",{p_owner_token:"owner",p_updates:updates,p_audits:audits,p_windows:windows});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each([null, -1, 2, 0.5, "1"])("rejects invalid count %s", async (n) => {
    await expect(persistFencedSettlements(mock(n).admin,"owner",updates,audits,windows)).rejects.toThrow("Fenced settlement persistence failed");
  });
  it("sanitizes database failures",async () => {
    await expect(persistFencedSettlements(mock(null,{message:"private"}).admin,"owner",updates,audits,windows)).rejects.toThrow(/^Fenced settlement persistence failed$/);
  });
});
