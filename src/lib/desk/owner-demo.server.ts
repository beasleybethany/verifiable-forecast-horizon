import { isConfiguredOwner } from "./owner-research";

type DemoStatus = "available" | "not_configured" | "rate_limited" | "unavailable";
type DemoRead = () => Promise<{ status: DemoStatus }>;
const COOLDOWN_MS = 60_000;

/** One manual, owner-authorized status check. Never returns account values or keys. */
export function createOwnerDemoCheck(read: DemoRead, clock = Date.now) {
  let nextAllowedAt = 0;
  let busy = false;
  return async (verifiedId: unknown, configuredId: unknown, anonymous: unknown): Promise<{ status: DemoStatus }> => {
    if (anonymous !== false || !isConfiguredOwner(verifiedId, configuredId)) throw new Error("Owner access required");
    if (busy || clock() < nextAllowedAt) return { status: "rate_limited" };
    busy = true;
    try {
      const { status } = await read();
      switch (status) {
        case "available":
        case "not_configured":
        case "rate_limited":
          return { status };
        default:
          return { status: "unavailable" };
      }
    } catch {
      return { status: "unavailable" };
    } finally {
      nextAllowedAt = clock() + COOLDOWN_MS;
      busy = false;
    }
  };
}
const check = createOwnerDemoCheck(async () => {
  const { readDemoBalance } = await import("../kalshi.server");
  return readDemoBalance();
});
export const checkOwnerDemoConnection = check;
