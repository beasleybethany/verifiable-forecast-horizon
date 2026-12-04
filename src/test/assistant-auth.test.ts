import { beforeEach, describe, expect, it, vi } from "vitest";
import { askDeskAssistant } from "@/lib/assistant.functions";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const mocks = vi.hoisted(() => ({
  middleware: vi.fn(),
  quota: vi.fn(),
  gateway: vi.fn(),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: { name: "required-auth-fixture" },
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: (value: unknown) => { mocks.middleware(value); return builder; },
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/lib/assistant/quota.server", () => ({ reserveAssistantQuota: mocks.quota }));
vi.mock("@/lib/assistant/llm.server", () => ({ askAssistant: mocks.gateway, MAX_MESSAGES: 8 }));

type Fixture = { userId: string; claims: { role: string; is_anonymous?: boolean } };
const invoke = askDeskAssistant as unknown as (args: {
  data: { messages: { role: "user"; content: string }[] };
  context: Fixture;
}) => Promise<unknown>;
const data = { messages: [{ role: "user" as const, content: "Explain the desk." }] };

beforeEach(() => {
  mocks.quota.mockReset().mockResolvedValue("allowed");
  mocks.gateway.mockReset().mockResolvedValue({ reply: "fixture", error: null, provider: "fixture" });
});
describe("assistant security boundary", () => {
  it("registers required authentication middleware", () => {
    expect(mocks.middleware).toHaveBeenCalledWith([requireSupabaseAuth]);
  });
  it.each([{ role: "anon" }, { role: "authenticated", is_anonymous: true }])(
    "rejects non-eligible claims before reserving paid usage", async claims => {
      await invoke({ data, context: { userId: "fixture", claims } });
      expect(mocks.quota).not.toHaveBeenCalled();
      expect(mocks.gateway).not.toHaveBeenCalled();
    },
  );
  it.each(["limited", "unavailable"])("blocks gateway when quota is %s", async quota => {
    mocks.quota.mockResolvedValue(quota);
    await invoke({ data, context: { userId: "verified", claims: { role: "authenticated" } } });
    expect(mocks.quota).toHaveBeenCalledWith("verified");
    expect(mocks.gateway).not.toHaveBeenCalled();
  });
  it("allows verified subjects with quota", async () => {
    await invoke({ data, context: { userId: "verified", claims: { role: "authenticated" } } });
    expect(mocks.gateway).toHaveBeenCalledWith(data.messages);
  });
});
