import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateCronRequest } from "./cron-auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("cron worker authentication", () => {
  it("returns a configuration error when no current secret is configured", async () => {
    vi.stubEnv("LOVABLE_CRON_SECRET", "");
    const response = await authenticateCronRequest(new Request("https://example.test/api/worker"));
    expect(response?.status).toBe(500);
  });

  it("accepts the independent forecast secret name", async () => {
    vi.stubEnv("FORECAST_CRON_SECRET", "independent-secret");
    const response = await authenticateCronRequest(new Request("https://example.test/api/worker", {
      headers: { authorization: "Bearer independent-secret" },
    }));
    expect(response).toBeNull();
  });

  it("rejects missing and incorrect bearer credentials", async () => {
    vi.stubEnv("LOVABLE_CRON_SECRET", "current-secret");
    const missing = await authenticateCronRequest(new Request("https://example.test/api/worker"));
    const incorrect = await authenticateCronRequest(new Request("https://example.test/api/worker", {
      headers: { authorization: "Bearer wrong-secret" },
    }));
    expect(missing?.status).toBe(401);
    expect(incorrect?.status).toBe(401);
  });

  it("accepts the current secret and the configured previous secret during rotation", async () => {
    vi.stubEnv("LOVABLE_CRON_SECRET", "current-secret");
    vi.stubEnv("LOVABLE_CRON_SECRET_PREVIOUS", "previous-secret");
    const current = await authenticateCronRequest(new Request("https://example.test/api/worker", {
      headers: { authorization: "Bearer current-secret" },
    }));
    const previous = await authenticateCronRequest(new Request("https://example.test/api/worker", {
      headers: { authorization: "Bearer previous-secret" },
    }));
    expect(current).toBeNull();
    expect(previous).toBeNull();
  });
});
