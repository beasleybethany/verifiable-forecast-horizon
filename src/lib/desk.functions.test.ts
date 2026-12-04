import { describe, expect, it, vi } from "vitest";
import { getDeskState } from "./desk.functions";
import { serveDeskState } from "./desk-state.server";
import { loadMarkets } from "./desk/markets.server";
import { loadGuards } from "./desk/guards.server";
import { recordCheckpoints } from "./desk/checkpoint.server";
import { settlePending } from "./desk/settle.server";
import { NO_GUARDS } from "./desk/forecast";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      inputValidator: () => builder,
      handler: (fn: () => unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("./kalshi.server", () => ({ checkKalshiAuth: vi.fn().mockResolvedValue("not_configured") }));
vi.mock("./desk/markets.server", () => ({ loadMarkets: vi.fn().mockResolvedValue({ views: [{ asset: "BTC" }], signed: false }) }));
vi.mock("./desk/guards.server", () => ({ loadGuards: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("./desk/checkpoint.server", () => ({ recordCheckpoints: vi.fn() }));
vi.mock("./desk/settle.server", () => ({ settlePending: vi.fn() }));

describe("public dashboard state", () => {
  it("reads state repeatedly without triggering persistence outside the scheduler", async () => {
    vi.mocked(loadGuards).mockResolvedValue({ BTC: NO_GUARDS });
    for (let i = 0; i < 3; i++) {
      const result = await getDeskState();
      expect(result).toMatchObject({ checkpointsWritten: 0, settlementsWritten: 0, guards: { BTC: NO_GUARDS } });
    }
    expect(recordCheckpoints).not.toHaveBeenCalled();
    expect(settlePending).not.toHaveBeenCalled();
  });
  it("reports unavailable guards without exposing storage details or invoking writers", async () => {
    vi.mocked(loadGuards).mockRejectedValue(new Error("internal database detail"));
    const result = await getDeskState();
    expect(result.errors).toContain("Safety guard data unavailable");
    expect(JSON.stringify(result)).not.toContain("internal database detail");
    expect(result.guards["BTC"]).toEqual(NO_GUARDS);
    expect(recordCheckpoints).not.toHaveBeenCalled();
    expect(settlePending).not.toHaveBeenCalled();
  });
});

describe("public market HTTP transport", () => {
  it("serves real market snapshots without private keys or storage", async () => {
    vi.mocked(loadGuards).mockRejectedValue(new Error("private database detail"));
    const response = await serveDeskState(new Request("https://example.test/api/public/desk-state"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await response.json();
    expect(result).toMatchObject({ kalshiAuth: "not_configured", signedRequests: false, markets: [{ asset: "BTC" }], guards: { BTC: NO_GUARDS }, checkpointsWritten: 0, settlementsWritten: 0 });
    expect(result.errors).toContain("Safety guard data unavailable");
    expect(JSON.stringify(result)).not.toContain("private database detail");
  });
  it("rejects mutations before reading markets", async () => {
    const before = vi.mocked(loadMarkets).mock.calls.length;
    const response = await serveDeskState(new Request("https://example.test/api/public/desk-state", { method: "POST" }));
    expect(response.status).toBe(405);
    expect(vi.mocked(loadMarkets).mock.calls.length).toBe(before);
  });
  it("coalesces concurrent polling", async () => {
    vi.mocked(loadGuards).mockResolvedValue({});
    const before = vi.mocked(loadMarkets).mock.calls.length;
    await Promise.all([1, 2, 3].map(() => serveDeskState(new Request("https://example.test/api/public/desk-state"))));
    expect(vi.mocked(loadMarkets).mock.calls.length).toBe(before + 1);
  });
  it("returns a sanitized failure if market retrieval throws", async () => {
    vi.mocked(loadMarkets).mockRejectedValueOnce(new Error("private upstream detail"));
    const response = await serveDeskState(new Request("https://example.test/api/public/desk-state"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Market snapshot unavailable" });
  });
});