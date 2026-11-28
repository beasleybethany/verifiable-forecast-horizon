import { describe, expect, it, vi } from "vitest";
import { persistFencedCheckpoints } from "./checkpoint-persistence.server";
import type { Admin } from "./server/admin";
const rows = [{ ticker: "synthetic" }], quality = [{ asset: "BTC" }];
const mock = (data: unknown, error: unknown = null) => {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { admin: { rpc } as unknown as Admin, rpc };
};
describe("fenced checkpoint persistence", () => {
  it.each([{written:1,quality:1},{written:0,quality:0}])("returns actual inserted counts %#", async (data) => {
    const { admin, rpc } = mock(data);
    await expect(persistFencedCheckpoints(admin,"test-owner",rows,quality)).resolves.toEqual(data);
    expect(rpc).toHaveBeenCalledWith("persist_worker_checkpoints",{p_owner_token:"test-owner",p_rows:rows,p_quality:quality});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("does not expose private database errors",async () => {
    const { admin } = mock(null,{message:"private database detail"});
    await expect(persistFencedCheckpoints(admin,"test-owner",rows,quality)).rejects.toThrow(/^Fenced checkpoint persistence failed$/);
  });
  it.each([null,{}, {written:2,quality:1},{written:0,quality:1},{written:1,quality:-1},{written:0.5,quality:0}])("rejects malformed count response %#",async (data) => {
    await expect(persistFencedCheckpoints(mock(data).admin,"test-owner",rows,quality)).rejects.toThrow("Fenced checkpoint persistence");
  });
});
