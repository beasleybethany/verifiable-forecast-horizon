import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validatePushEndpoint, validatePushSubscription } from "./web-push-policy.server";

describe("review-only Web Push endpoint policy", () => {
  it.each(["https://web.push.apple.com/QTest123", "https://fcm.googleapis.com/fcm/send/device-123", "https://updates.push.services.mozilla.com/wpush/v2/device-123"])("accepts narrow known provider URLs: %s", endpoint => {
    expect(validatePushEndpoint(endpoint)).toBe(endpoint);
  });
  it.each(["http://web.push.apple.com/x", "https://web.push.apple.com.evil.example/x", "https://127.0.0.1/x", "https://[::1]/x", "https://web.push.apple.com@evil.example/x", "https://user@web.push.apple.com/x", "https://web.push.apple.com:1234/x", "https://web.push.apple.com/x?token=1", "https://web.push.apple.com/x#fragment", "https://web.push.apple.com/a/../x", "https://web.push.apple.com/%2f%2f", "https://fcm.googleapis.com/v1/projects/abc/messages:send", "https://updates.push.services.mozilla.com/", "https://web.push.apple.com./x", "https://web.push.apple.com\\@evil.example/x"])("rejects unsafe or unsupported endpoints: %s", endpoint => {
    expect(validatePushEndpoint(endpoint)).toBeNull();
  });
  it("accepts valid canonical curve points and auth keys but rejects malformed or off-curve material", () => {
    const curve = createECDH("prime256v1");
    const p256dh = curve.generateKeys().toString("base64url");
    const auth = Buffer.alloc(16, 3).toString("base64url");
    const subscription = { endpoint: "https://web.push.apple.com/QTest123", keys: { p256dh, auth } };
    expect(validatePushSubscription(subscription)).toEqual(subscription);
    expect(validatePushSubscription({...subscription, keys: {p256dh, auth: auth + "="}})).toBeNull();
    expect(validatePushSubscription({...subscription, keys: {p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url"), auth}})).toBeNull();
    expect(validatePushSubscription({...subscription, keys: {p256dh, auth: "bad"}})).toBeNull();
  });
});
