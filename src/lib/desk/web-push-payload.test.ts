import { describe, expect, it } from "vitest";
import { parseHealthPush, safeHealthPushPath } from "./web-push-payload";

describe("review-only Web Push health payload", () => {
  it("constructs only fixed user-visible content and same-origin path", () => {
    expect(parseHealthPush(JSON.stringify({version: 1, kind: "health", eventId: "check_123"}))).toEqual({
      title: "Horizon Observatory",
      options: { body: "A research system health update is available. Open Horizon for details.",
        tag: "horizon-health-check_123", data: { path: "/desk/system-health" } },
    });
  });
  it.each([null, "{}", "not-json", "[]", '{"version":1,"kind":"trade","eventId":"id"}',
    '{"version":1,"kind":"health","eventId":"https://example.com"}',
    '{"version":1,"kind":"health","eventId":"id","path":"https://example.com"}',
    "x".repeat(513)])("rejects malformed or unrecognized input", value => {
    expect(parseHealthPush(value)).toBeNull();
  });
  it.each(["https://example.com", "//example.com", "/desk/system-health?redirect=x", "/owner", undefined])("cannot route arbitrary click targets", value => {
    expect(safeHealthPushPath(value)).toBe("/");
  });
});
