import { afterEach, describe, expect, it, vi } from "vitest";

const vars = ["KALSHI_API_KEY_ID", "KALSHI_PRIVATE_KEY", "KALSHI_LIVE_API_KEY_ID", "KALSHI_LIVE_PRIVATE_KEY"] as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup() {
  vi.resetModules();
  for (const key of vars) vi.stubEnv(key, "");
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return { ...await import("./kalshi.server"), fetchMock };
}

describe("Kalshi read-only authentication boundary", () => {
  it("does not send an unsigned required-auth request", async () => {
    const { kalshiGet, fetchMock } = await setup();
    await expect(kalshiGet("/portfolio/balance", { requireAuth: true })).rejects.toThrow("authentication is not configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats whitespace-only credentials as absent", async () => {
    const { checkKalshiAuth, fetchMock } = await setup();
    vi.stubEnv("KALSHI_API_KEY_ID", "  ");
    vi.stubEnv("KALSHI_PRIVATE_KEY", "  ");
    expect(await checkKalshiAuth()).toBe("not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("continues public reads without credentials and disables redirects", async () => {
    const { kalshiGet, fetchMock } = await setup();
    expect((await kalshiGet("/markets")).signed).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/markets"), expect.objectContaining({
      method: "GET", redirect: "error", cache: "no-store", headers: { Accept: "application/json" },
    }));
  });

  it("does not fall back to unsigned requests when a required key is malformed", async () => {
    const { kalshiGet, fetchMock } = await setup();
    vi.stubEnv("KALSHI_API_KEY_ID", "test-id");
    vi.stubEnv("KALSHI_PRIVATE_KEY", "invalid-key");
    await expect(kalshiGet("/portfolio/balance", { requireAuth: true })).rejects.toThrow("private key could not be read");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
