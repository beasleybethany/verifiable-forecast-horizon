import { describe, expect, it } from "vitest";
import { pickProvider } from "./llm.server";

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
