/** This module has no secrets or I/O. */
export type AlertKind = "test" | "signal" | "health" | "command";
export type AlertEvent = { eventId: string; kind: AlertKind; text: string };
export type DeliveryError = "provider_rejected" | "delivery_unknown" | "ledger_unavailable";
export type DeliveryOutcome = "sent" | "duplicate" | "not_configured" | "disabled" | DeliveryError;
export function centralQuietHours(now: number) {
  const hour = Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",hourCycle:"h23"}).format(now));
  return hour >= 22 || hour < 7;
}
/** Explicit owner test is audible; other messages can be silent in quiet hours. */
export function disableNotification(kind: AlertKind, now: number, quiet: boolean, criticalOverride: boolean) {
  return kind === "command" || (kind !== "test" && quiet && centralQuietHours(now) && !(kind==="health"&&criticalOverride));
}
export function safeDeliveryError(code: unknown): DeliveryError | null {
  return code==="provider_rejected"||code==="delivery_unknown"||code==="ledger_unavailable" ? code : null;
}
export function ownerTestEvent(now: number): AlertEvent {
  return {eventId:`test:${Math.floor(now/60_000)}`,kind:"test",
    text:"✅ Horizon Observatory test alert. If you heard a sound or vibration, your phone notifications are working. Paper research only."};
}
export function validEvent(event: AlertEvent) {
  return /^(test|signal|health|command):[A-Za-z0-9:_.-]{1,180}$/.test(event.eventId) && event.eventId.startsWith(event.kind+":") &&
    ["test","signal","health","command"].includes(event.kind) && event.text.length>0 && event.text.length<=2000;
}
