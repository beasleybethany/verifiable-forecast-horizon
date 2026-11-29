import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimitError } from "@lovable.dev/ai-gateway";
import { askAssistant, REFUSAL } from "./llm.server";

const mocks = vi.hoisted(() => ({
  markets: vi.fn(),
  records: vi.fn(),
  models: vi.fn(),
  generateResponse: vi.fn(),
}));
vi.mock("@lovable.dev/ai-gateway", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lovable.dev/ai-gateway")>();
  return { ...actual, generateResponse: mocks.generateResponse };
});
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

describe("research assistant evidence and Lovable AI", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.markets.mockResolvedValue({ views: [], signed: false });
    mocks.records.mockResolvedValue({ data: [], error: null });
    mocks.models.mockResolvedValue({ data: [], error: null });
    mocks.generateResponse.mockResolvedValue({
      output: [{ type: "message", content: [{ type: "output_text", text: "No current contracts available." }] }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not call Lovable AI when prediction evidence failed to load", async () => {
    mocks.records.mockResolvedValue({ data: null, error: { message: "private fixture" } });
    expect(await askAssistant([{ role: "user", content: "What is the record?" }])).toEqual({
      reply: null, error: "Research evidence is unavailable. Try again when the desk reconnects.", provider: null,
    });
    expect(mocks.generateResponse).not.toHaveBeenCalled();
  });

  it("does not confuse a failed model read with an empty model table", async () => {
    mocks.models.mockResolvedValue({ data: [], error: { message: "private fixture" } });
    expect((await askAssistant([{ role: "user", content: "Is a model validated?" }])).reply).toBeNull();
    expect(mocks.generateResponse).not.toHaveBeenCalled();
  });

  it("withholds answers when the market snapshot throws", async () => {
    mocks.markets.mockRejectedValue(new Error("private fixture"));
    expect((await askAssistant([{ role: "user", content: "What is BTC doing?" }])).error).toContain("evidence is unavailable");
    expect(mocks.generateResponse).not.toHaveBeenCalled();
  });

  it("uses Lovable AI with the public desk snapshot and concise output limits", async () => {
    const result = await askAssistant([{ role: "user", content: "What is the record?" }]);
    expect(result).toEqual({ reply: "No current contracts available.", error: null, provider: "Lovable AI" });
    expect(mocks.generateResponse).toHaveBeenCalledWith(expect.objectContaining({
      model: "openai/gpt-6-astra",
      max_output_tokens: 400,
      reasoning: { effort: "low" },
      input: [{ role: "user", content: "What is the record?" }],
    }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    const request = mocks.generateResponse.mock.calls[0]![0] as { instructions: string };
    const context = JSON.parse(request.instructions.split("DESK STATE (JSON):\n").pop()!);
    expect(context).toMatchObject({ marketCoverage: "unavailable", productionModels: [], recentPredictions: [] });
  });

  it("returns a provider refusal without issuing another request", async () => {
    mocks.generateResponse.mockResolvedValue({
      output: [{ type: "message", content: [{ type: "refusal", refusal: "I cannot provide trading instructions." }] }],
    });
    expect(await askAssistant([{ role: "user", content: "Explain the desk" }])).toEqual({
      reply: "I cannot provide trading instructions.", error: null, provider: "Lovable AI",
    });
    expect(mocks.generateResponse).toHaveBeenCalledTimes(1);
  });

  it("refuses trade execution locally without calling Lovable AI", async () => {
    expect(await askAssistant([{ role: "user", content: "Please buy 2 contracts and place the order" }])).toEqual({
      reply: REFUSAL, error: null, provider: null,
    });
    expect(mocks.generateResponse).not.toHaveBeenCalled();
  });

  it("handles Lovable AI rate limits without logging provider response bodies", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.generateResponse.mockRejectedValue(new RateLimitError("private fixture"));
    expect(await askAssistant([{ role: "user", content: "Explain the desk" }])).toEqual({
      reply: null, error: "Lovable AI rate limit reached. Try again in a moment.", provider: "Lovable AI",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("private fixture");
  });
});
