import { createHash } from "node:crypto";
import { parseHealthPush } from "./web-push-payload";
import { validatePushSubscription, type ValidatedPushSubscription } from "./web-push-policy.server";

/** Staging-only orchestration. No transport, database adapter, scheduler or route is wired. */
export type PushEvent = { eventId: string; capturedAt: number; expiresAt: number };
export type PushDevice = { id: string; version: string; enabled: boolean; quietHours: boolean; subscription: unknown };
export type PushOutcome = "disabled" | "expired" | "quiet_hours" | "invalid" | "duplicate" |
  "revoked" | "accepted" | "provider_rejected" | "delivery_unknown" | "ledger_unavailable";
export type PushClaimResult = "claimed" | "duplicate" | "revoked";
export interface PushLedger {
  /** Atomically verify version and consent and claim unique(device,event); never reclaim an ambiguous attempt. */
  claim(deviceId: string, version: string, eventId: string, expiresAt: number): Promise<PushClaimResult>;
  /** Re-read consent before I/O. A revoke already in-flight cannot retract provider acceptance. */
  activeVersion(deviceId: string, version: string): Promise<boolean>;
  finish(deviceId: string, eventId: string, outcome: PushOutcome): Promise<void>;
  revoke(deviceId: string, version: string): Promise<void>;
}
export interface VerifiedPushTransport {
  /** Must enforce endpoint revalidation, pinned public DNS, verified TLS, no redirect and bounded timeout. */
  send(subscription: ValidatedPushSubscription, payload: string, ttlSeconds: number): Promise<number>;
}
const quietNow = (now: number) => {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(now));
  return hour >= 22 || hour < 7;
};
export async function dispatchHealthPush(
  event: PushEvent, device: PushDevice, dependencies: { enabled: boolean; now: () => number; ledger: PushLedger; transport: VerifiedPushTransport },
): Promise<PushOutcome> {
  if (!dependencies.enabled || !device.enabled) return "disabled";
  const { ledger, transport, now } = dependencies;
  const at = now();
  if (!Number.isFinite(at) || !Number.isFinite(event.capturedAt) || !Number.isFinite(event.expiresAt) ||
      event.capturedAt > at || event.expiresAt <= at || event.expiresAt - event.capturedAt > 120_000) return "expired";
  if (device.quietHours && quietNow(at)) return "quiet_hours";
  if (!/^health:[A-Za-z0-9:_.-]{1,180}$/.test(event.eventId)) return "invalid";
  const subscription = validatePushSubscription(device.subscription);
  if (!subscription) return "invalid";
  const eventId = createHash("sha256").update(event.eventId).digest("hex");
  const payload = JSON.stringify({ version: 1, kind: "health", eventId });
  if (!parseHealthPush(payload)) return "invalid";
  try {
    const claim = await ledger.claim(device.id, device.version, eventId, event.expiresAt);
    if (claim !== "claimed") return claim;
  } catch { return "ledger_unavailable"; }
  let outcome: PushOutcome;
  try {
    const active = await ledger.activeVersion(device.id, device.version);
    const current = now();
    if (!active) outcome = "revoked";
    else if (!Number.isFinite(current) || current < at || current >= event.expiresAt) outcome = "expired";
    else if (device.quietHours && quietNow(current)) outcome = "quiet_hours";
    else {
      const status = await transport.send(subscription, payload, Math.floor((event.expiresAt - current) / 1000));
      if (status >= 200 && status < 300) outcome = "accepted";
      else if (status === 404 || status === 410) {
        await ledger.revoke(device.id, device.version);
        outcome = "revoked";
      } else outcome = status >= 400 && status < 500 ? "provider_rejected" : "delivery_unknown";
    }
  } catch { outcome = "delivery_unknown"; }
  try { await ledger.finish(device.id, eventId, outcome); } catch { return "delivery_unknown"; }
  return outcome;
}
