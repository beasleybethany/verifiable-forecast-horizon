import { describe, expect, it, vi } from "vitest";
import { persistFencedIngestion } from "./ingestion-persistence.server";
import type { Admin } from "./server/admin";
const candles = [{ asset: "BTC" }], windows = [{ ticker: "synthetic" }];
function mock(data: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { rpc, admin: { rpc } as unknown as Admin };
}
describe("fenced ingestion persistence", () => {
  it.each([{candles:1,windows:1},{candles:0,windows:0}])("returns actual counts %#", async (data) => {
    const { rpc, admin } = mock(data);
    await expect(persistFencedIngestion(admin,"owner",candles,windows)).resolves.toEqual(data);
    expect(rpc).toHaveBeenCalledWith("persist_worker_ingestion",{p_owner_token:"owner",p_candles:candles,p_windows:windows});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each([null,{}, {candles:2,windows:1},{candles:0,windows:-1},{candles:0.5,windows:0}])("rejects malformed count %#", async (data) => {
    await expect(persistFencedIngestion(mock(data).admin,"owner",candles,windows)).rejects.toThrow("Fenced ingestion persistence");
  });
  it("sanitizes database errors",async () => {
    await expect(persistFencedIngestion(mock(null,{message:"private detail"}).admin,"owner",candles,windows)).rejects.toThrow(/^Fenced ingestion persistence failed$/);
  });
});
