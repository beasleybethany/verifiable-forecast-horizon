import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askAssistant, pickProvider } from "./llm.server";

describe("research assistant provider configuration", () => {
  it("uses a supported default OpenAI model when an OpenAI key is configured", () => {
    const provider = pickProvider({ OPENAI_API_KEY: "test-key" });
    expect(provider).toMatchObject({
      name: "OpenAI",
      type: "openai",
      model: "gpt-4o-mini",
      apiKey: "test-key",
    });
  });

  it("uses a supported default Anthropic model when only an Anthropic key is configured", () => {
    const provider = pickProvider({ ANTHROPIC_API_KEY: "test-key" });
    expect(provider).toMatchObject({
      name: "Anthropic",
      type: "anthropic",
      model: "claude-3-5-haiku-latest",
      apiKey: "test-key",
    });
  });

  it("honors an explicitly configured provider model", () => {
    const provider = pickProvider({ OPENAI_API_KEY: "test-key", OPENAI_MODEL: "configured-model" });
    expect(provider?.model).toBe("configured-model");
  });

  it("reports no provider when no API key is configured", () => {
    expect(pickProvider({})).toBeNull();
  });
});

const mocks = vi.hoisted(() => ({
  markets: vi.fn(),
  records: vi.fn(),
  models: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("../desk/markets.server", () => ({ loadMarkets: mocks.markets }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => table === "records"
        ? { order: () => ({ limit: mocks.records }) }
        : { eq: () => ({ limit: mocks.models }) },
    }),
  },
}));

describe("assistant evidence availability", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.markets.mockResolvedValue({ views: [], signed: false });
    mocks.records.mockResolvedValue({ data: [], error: null });
    mocks.models.mockResolvedValue({ data: [], error: null });
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "No current contracts available." } }],
    }), { status: 200 }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not send a question to the provider when prediction evidence failed to load", async () => {
    mocks.records.mockResolvedValue({ data: null, error: { message: "private fixture" } });
    expect(await askAssistant([{ role: "user", content: "What is the record?" }])).toEqual({
      reply: null, error: "Research evidence is unavailable. Try again when the desk reconnects.", provider: null,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("does not confuse a failed model read with an empty model table", async () => {
    mocks.models.mockResolvedValue({ data: [], error: { message: "private fixture" } });
    expect((await askAssistant([{ role: "user", content: "Is a model validated?" }])).reply).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("withholds answers when the market snapshot throws", async () => {
    mocks.markets.mockRejectedValue(new Error("private fixture"));
    expect((await askAssistant([{ role: "user", content: "What is BTC doing?" }])).error).toContain("evidence is unavailable");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("distinguishes a successful empty database read from unavailable market data", async () => {
    const r = await askAssistant([{ role: "user", content: "What is the record?" }]);
    expect(r.error).toBeNull();
    const request = JSON.parse(mocks.fetch.mock.calls[0]![1].body);
    const context = JSON.parse(request.messages[0].content.split("DESK STATE (JSON):\n").pop());
    expect(context).toMatchObject({ marketCoverage: "unavailable", productionModels: [], recentPredictions: [] });
  });

  it("does not log arbitrary provider response bodies", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetch.mockResolvedValue(new Response("private fixture", { status: 502 }));
    expect((await askAssistant([{ role: "user", content: "Explain the desk" }])).reply).toBeNull();
    expect(JSON.stringify(log.mock.calls)).not.toContain("private fixture");
  });
});
