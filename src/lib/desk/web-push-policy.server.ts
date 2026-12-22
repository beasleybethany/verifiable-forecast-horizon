import { ECDH } from "node:crypto";

/** Review-only input validation. Not a transport, subscription API, or SSRF guarantee. */
const ALLOWED_PUSH_HOSTS = new Set(["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"]);
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export type ValidatedPushSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export function validatePushEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("https://") || /[\s\\]/.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.search || !ALLOWED_PUSH_HOSTS.has(url.hostname)) return null;
  // Reject alternate representations, traversal normalization and requests to provider roots.
  if (url.href !== value || url.pathname === "/" || !/^\/[A-Za-z0-9_./~-]+$/.test(url.pathname)) return null;
  if (url.hostname === "fcm.googleapis.com" && !/^\/fcm\/send\/[A-Za-z0-9_~.-]+$/.test(url.pathname)) return null;
  if (url.hostname === "updates.push.services.mozilla.com" && !/^\/wpush\/v2\/[A-Za-z0-9_~.-]+$/.test(url.pathname)) return null;
  return url.href;
}

function decodeKey(value: unknown, length: number): Buffer | null {
  if (typeof value !== "string" || value.length !== Math.ceil(length * 8 / 6) || !BASE64URL.test(value)) return null;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === length && decoded.toString("base64url") === value ? decoded : null;
}

export function validatePushSubscription(input: unknown): ValidatedPushSubscription | null {
  if (!input || typeof input !== "object") return null;
  const sub = input as Record<string, unknown>;
  const endpoint = validatePushEndpoint(sub["endpoint"]);
  if (!endpoint || !sub["keys"] || typeof sub["keys"] !== "object") return null;
  const keys = sub["keys"] as Record<string, unknown>;
  const point = decodeKey(keys["p256dh"], 65);
  const auth = decodeKey(keys["auth"], 16);
  if (!point || point[0] !== 4 || !auth) return null;
  try { ECDH.convertKey(point, "prime256v1"); } catch { return null; }
  return { endpoint, keys: { p256dh: point.toString("base64url"), auth: auth.toString("base64url") } };
}
