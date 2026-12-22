/** Review-only payload contract: no service-worker registration or dispatch. */
export function parseHealthPush(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 512) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || v["version"] !== 1 || v["kind"] !== "health" ||
      typeof v["eventId"] !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(v["eventId"])) return null;
  return {
    title: "Horizon Observatory",
    options: {
      body: "A research system health update is available. Open Horizon for details.",
      tag: "horizon-health-" + v["eventId"],
      data: { path: "/desk/system-health" },
    },
  } as const;
}

export function safeHealthPushPath(input: unknown): "/desk/system-health" | "/" {
  return input === "/desk/system-health" ? input : "/";
}
