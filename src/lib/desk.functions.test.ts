import { describe, expect, it, vi } from "vitest";
import { getDeskState } from "./desk.functions";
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
vi.mock("./kalshi.server", () => ({ checkKalshiAuth: vi.fn().mockResolvedValue("not_configured"), kalshiPublicCooldownMs: vi.fn().mockReturnValue(0) }));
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
