import { createECDH } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { dispatchHealthPush, type PushLedger } from "./web-push-dispatch.server";
const start = Date.parse("2026-12-22T18:00:00Z");
function fixture() {
  const event = { eventId: "health:test:123", capturedAt: start, expiresAt: start + 90_000 };
  const device = { id: "device", version: "version", enabled: true, quietHours: true, subscription: {
    endpoint: "https://web.push.apple.com/Device123", keys: { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: Buffer.alloc(16).toString("base64url") },
  } };
  const ledger: PushLedger = { claim: vi.fn(async () => "claimed" as const), activeVersion: vi.fn(async () => true), finish: vi.fn(async () => undefined), revoke: vi.fn(async () => undefined) };
  const dependencies = { enabled: true, now: () => start, ledger, transport: { send: vi.fn(async () => 201) } };
  return { event, device, dependencies };
}
describe("unwired Web Push dispatch orchestration", () => {
  it("requires enable, fresh health event, consent and validated endpoint", async () => {
    const { event, device, dependencies } = fixture();
    expect(await dispatchHealthPush(event, device, {...dependencies, enabled: false})).toBe("disabled");
    expect(await dispatchHealthPush(event, {...device, enabled: false}, dependencies)).toBe("disabled");
    expect(await dispatchHealthPush({...event, expiresAt: start}, device, dependencies)).toBe("expired");
    expect(await dispatchHealthPush({...event, eventId: "signal:bad"}, device, dependencies)).toBe("invalid");
    expect(await dispatchHealthPush(event, {...device, subscription: { endpoint: "http://localhost" }}, dependencies)).toBe("invalid");
    expect(dependencies.ledger.claim).not.toHaveBeenCalled();
    expect(dependencies.transport.send).not.toHaveBeenCalled();
  });
  it("suppresses Central quiet hours and deduplicated or revoked claims", async () => {
    const { event, device, dependencies } = fixture();
    const night = Date.parse("2026-12-22T04:30:00Z");
    expect(await dispatchHealthPush({...event, capturedAt: night, expiresAt: night+90_000}, device, {...dependencies, now: () => night})).toBe("quiet_hours");
    vi.mocked(dependencies.ledger.claim).mockResolvedValueOnce("duplicate");
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("duplicate");
    vi.mocked(dependencies.ledger.activeVersion).mockResolvedValueOnce(false);
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("revoked");
    expect(dependencies.transport.send).not.toHaveBeenCalled();
  });
  it("sends neutral payload, marks provider acceptance not receipt, revokes on 410", async () => {
    const { event, device, dependencies } = fixture();
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("accepted");
    expect(dependencies.transport.send).toHaveBeenCalledWith(device.subscription, expect.stringMatching(/^\{"version":1,"kind":"health","eventId":"[a-f0-9]{64}"\}$/), 90);
    dependencies.transport.send.mockResolvedValueOnce(410);
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("revoked");
    expect(dependencies.ledger.revoke).toHaveBeenCalledWith(device.id, device.version);
  });
  it("treats network error and failure to acknowledge as ambiguous, never retries", async () => {
    const { event, device, dependencies } = fixture();
    dependencies.transport.send.mockRejectedValueOnce(new Error("secret provider error"));
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("delivery_unknown");
    expect(dependencies.transport.send).toHaveBeenCalledTimes(1);
    vi.mocked(dependencies.ledger.finish).mockRejectedValueOnce(new Error("db unavailable"));
    expect(await dispatchHealthPush(event, device, dependencies)).toBe("delivery_unknown");
    expect(dependencies.transport.send).toHaveBeenCalledTimes(2);
  });
});
