import { afterEach, describe, expect, it, vi } from "vitest";
import { kalshiGet } from "./kalshi.server";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("authenticated market read boundary", () => {
  it("never sends an unsigned request to a required-auth endpoint", async () => {
    vi.stubEnv("KALSHI_LIVE_API_KEY_ID", "");
    vi.stubEnv("KALSHI_LIVE_PRIVATE_KEY", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(kalshiGet("/portfolio/balance", { requireAuth: true })).rejects.toThrow("credentials not configured");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("permits unsigned public market reads without a private key", async () => {
    vi.stubEnv("KALSHI_LIVE_API_KEY_ID", "");
    vi.stubEnv("KALSHI_LIVE_PRIVATE_KEY", "");
    const fetcher = vi.fn().mockResolvedValue(Response.json({ markets: [] }));
    vi.stubGlobal("fetch", fetcher);
    expect(await kalshiGet("/markets")).toMatchObject({ body: { markets: [] }, signed: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});