// Server-only Kalshi client. Signs authenticated requests with the account's API key (Ed25519, or RSA-PSS / SHA-256)
// when KALSHI_LIVE_API_KEY_ID + KALSHI_LIVE_PRIVATE_KEY are configured. Order submission is
// server-only and always uses an explicit demo/live credential pair.

import type { KalshiAuthStatus } from "./desk/auth-status";
import { canPlaceDemoOrders, canPlaceLiveOrders, demoCollidesWithProduction, resolveProductionCredentials } from "./desk/trading-env";

// Kalshi requires GET migration to the dedicated read host before Jan 14,
// 2027. Shared compatibility host remains a transport-only fallback.
export const KALSHI_HOST = "https://external-api-read.kalshi.com";
const KALSHI_DEMO_READ_HOST = "https://external-api-read.demo.kalshi.co";
export const KALSHI_PREFIX = "/trade-api/v2";
const KALSHI_COMPAT_HOST = "https://api.elections.kalshi.com";
let preferCompatUntil = 0;
let publicReachableUntil = 0;
let publicProbe: { promise: Promise<unknown>; deadline: number } | null = null;
let publicBackoff: { until: number; status: number; message: string } | null = null;

export type KalshiAuthState = "authenticated" | "rejected" | "not_configured" | "invalid_key" | "unavailable" | "rate_limited";

let cachedKey: { pem: string; key: CryptoKey; alg: "Ed25519" | "RSA-PSS" } | null = null;
let authCache: { state: KalshiAuthState; checkedAt: number } | null = null;
let authRefresh: Promise<KalshiAuthState> | null = null;

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i] ?? 0);
  return btoa(s);
}

function derLen(n: number): number[] {
  if (n < 0x80) return [n];
  const bytes: number[] = [];
  while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
  return [0x80 | bytes.length, ...bytes];
}

/** Wraps a PKCS#1 RSAPrivateKey in a PKCS#8 PrivateKeyInfo so WebCrypto can import it. */
function pkcs1ToPkcs8(pkcs1: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const version = [0x02, 0x01, 0x00];
  const algId = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLen(pkcs1.length)];
  const bodyLen = version.length + algId.length + octet.length + pkcs1.length;
  const head = [0x30, ...derLen(bodyLen), ...version, ...algId, ...octet];
  const out = new Uint8Array(new ArrayBuffer(head.length + pkcs1.length));
  out.set(head, 0);
  out.set(pkcs1, head.length);
  return out;
}

async function importKey(pemRaw: string): Promise<{ key: CryptoKey; alg: "Ed25519" | "RSA-PSS" }> {
  if (cachedKey && cachedKey.pem === pemRaw) return cachedKey;
  let pem = pemRaw.trim();
  if (pem.startsWith('"') && pem.endsWith('"')) {
    const decoded: unknown = JSON.parse(pem);
    if (typeof decoded !== "string") throw new Error("Invalid private key encoding");
    pem = decoded;
  }
  pem = pem.replace(/\\r\\n|\\n|\\r/g, "\n").trim();
  const isPkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
  const body = pem.replace(/-----(BEGIN|END) (RSA )?PRIVATE KEY-----/g, "").replace(/\s/g, "");
  if (!body || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) throw new Error("Invalid private key encoding");
  const der = b64ToBytes(body);
  const head = Array.from(der.slice(0, 24)).map((b) => b.toString(16).padStart(2, "0")).join("");
  // OID 1.3.101.112 (06 03 2b 65 70) marks an Ed25519 PKCS#8 key; otherwise treat as RSA.
  const alg = !isPkcs1 && head.includes("06032b6570") ? "Ed25519" : "RSA-PSS";
  const key =
    alg === "Ed25519"
      ? await crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, false, ["sign"])
      : await crypto.subtle.importKey("pkcs8", isPkcs1 ? pkcs1ToPkcs8(der) : der, { name: "RSA-PSS", hash: "SHA-256" }, false, ["sign"]);
  cachedKey = { pem: pemRaw, key, alg };
  return cachedKey;
}

async function signedHeaders(method: string, path: string): Promise<Record<string, string> | null> {
  const credentials = resolveProductionCredentials();
  if (!credentials) return null;
  return signWithExplicitKey(method, path, credentials.keyId, credentials.pem);
}

async function signWithExplicitKey(method: string, path: string, keyId: string, pem: string): Promise<Record<string, string>> {
  const { key, alg } = await importKey(pem);
  const ts = String(Date.now());
  const msg = new TextEncoder().encode(ts + method.toUpperCase() + path.split("?")[0]);
  const sig = await crypto.subtle.sign(alg === "Ed25519" ? { name: "Ed25519" } : { name: "RSA-PSS", saltLength: 32 }, key, msg);
  return {
    "KALSHI-ACCESS-KEY": keyId.trim(),
    "KALSHI-ACCESS-TIMESTAMP": ts,
    "KALSHI-ACCESS-SIGNATURE": bytesToB64(sig),
  };
}

/** Workers-compatible fetch that never follows redirects or exposes Location. */
async function fetchWithoutRedirect(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, { ...init, redirect: "manual" });
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
    try { await res.body?.cancel(); } catch { /* Discard unused provider body. */ }
    throw new KalshiError("Kalshi redirect rejected", 502);
  }
  return res;
}

export class KalshiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** Public research data can fail over once between Kalshi's two documented
 * production hosts. Never transmit credentials on this path or retry a 429. */
function failureCategory(error: unknown): string {
  // No raw upstream messages, URLs, headers or credentials enter diagnostics.
  const name = error instanceof Error ? error.name : "";
  return name === "TimeoutError" ? "timeout" : name === "AbortError" ? "aborted" : name === "TypeError" ? "transport" : "unknown";
}

/** Also used by the process-local market quote cache before returning any saved response. */
export function assertPublicAvailable() {
  if (publicBackoff && Date.now() < publicBackoff.until) {
    throw new KalshiError(publicBackoff.message, publicBackoff.status);
  }
}

/** Expose just the remaining public-provider cooldown, never response headers or credentials. */
export function kalshiPublicCooldownMs(now = Date.now()): number {
  return publicBackoff?.status === 429 ? Math.max(0, publicBackoff.until - now) : 0;
}

function publicRetryDeadline(value: string | null, now: number): number {
  const raw = value?.trim() ?? "";
  const deadline = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : raw ? Date.parse(raw) : NaN;
  return Number.isSafeInteger(deadline) ? Math.max(now + 30_000, deadline) : now + 30_000;
}

async function readPublicKalshi<T>(full: string): Promise<{ body: T; url: string; signed: boolean }> {
  const hosts = Date.now() < preferCompatUntil ? [KALSHI_COMPAT_HOST, KALSHI_HOST] : [KALSHI_HOST, KALSHI_COMPAT_HOST];
  const failures: string[] = [];
  for (const host of hosts) {
    const url = host + full;
    let response: Response;
    try {
      response = await fetchWithoutRedirect(url, { headers: { Accept: "application/json" }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(4000) });
    } catch (error) {
      failures.push((host === KALSHI_HOST ? "primary" : "compatible") + ": " + failureCategory(error));
      continue;
    }
    publicReachableUntil = Date.now() + 30_000; // Transport evidence, not proof of usable market data.
    if (!response.ok) {
      if (response.status === 429) {
        const now = Date.now();
        const until = Math.max(publicBackoff?.until ?? 0, publicRetryDeadline(response.headers.get("Retry-After"), now));
        publicBackoff = { until, status: 429, message: "Kalshi HTTP 429 (public reads temporarily deferred)" };
      }
      try { await response.body?.cancel(); } catch { /* Discard unused provider body. */ }
      throw new KalshiError(`Kalshi HTTP ${response.status}`, response.status);
    }
    const body = await response.json() as T;
    preferCompatUntil = host === KALSHI_COMPAT_HOST ? Date.now() + 60_000 : 0;
    return { body, url, signed: false };
  }
  const message = "Kalshi network failure on both production hosts (" + failures.join("; ") + ")";
  // Avoid a retry storm across the other series or settlement lookups.
  // This is short-lived in-process backoff only, never cached market data.
  const until = Date.now() + 15_000;
  if (!publicBackoff || publicBackoff.until <= Date.now() || (publicBackoff.status !== 429 && publicBackoff.until <= until)) publicBackoff = { until, status: -1, message };
  publicReachableUntil = 0;
  throw new KalshiError(message, -1);
}

async function publicKalshiGet<T>(full: string): Promise<{ body: T; url: string; signed: boolean }> {
  assertPublicAvailable();
  // Until a host responds, only one request probes connectivity. Concurrent
  // callers then fetch their own paths, or fail closed if both hosts failed.
  const existingProbe = publicProbe;
  if (existingProbe) {
    // An invocation can be canceled by its host. Never let a shared probe
    // hold subsequent callers indefinitely, even if its own promise is lost.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        existingProbe.promise,
        new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, existingProbe.deadline - Date.now())); }),
      ]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
    if (publicProbe === existingProbe && Date.now() >= existingProbe.deadline) {
      publicProbe = null;
      throw new KalshiError("Kalshi connectivity probe expired", -1);
    }
    assertPublicAvailable();
  }
  if (Date.now() < publicReachableUntil) return readPublicKalshi<T>(full);
  const request = readPublicKalshi<T>(full);
  const probe = { promise: request.then(() => undefined, () => undefined), deadline: Date.now() + 10_000 };
  publicProbe = probe;
  try { return await request; }
  finally { if (publicProbe === probe) publicProbe = null; }
}

/** GET a Kalshi endpoint (path relative to /trade-api/v2). Public research reads never sign. */
export async function kalshiGet<T>(path: string, opts: { requireAuth?: boolean } = {}): Promise<{ body: T; url: string; signed: boolean }> {
  const full = KALSHI_PREFIX + path;
  const url = KALSHI_HOST + full;
  let headers: Record<string, string> = { Accept: "application/json" };
  let signed = false;
  const state = authCache?.state;
  // Do not keep signing after a known rejection/invalid key unless the caller requires auth.
  const publicMarketRead = /^\/(markets|events|series)(?:[/?]|$)/.test(path);
  if (publicMarketRead && !opts.requireAuth) return publicKalshiGet<T>(full);
  const useAuth = opts.requireAuth || (!publicMarketRead && (state === undefined || state === "authenticated"));
  if (useAuth) {
    try {
      const h = await signedHeaders("GET", full);
      if (h) { headers = { ...headers, ...h }; signed = true; }
    } catch {
      authCache = { state: "invalid_key", checkedAt: Date.now() };
      if (opts.requireAuth) throw new KalshiError("Kalshi private key could not be read", 0);
    }
  }
  if (opts.requireAuth && !signed) throw new KalshiError("Kalshi credentials unavailable", 0);
  let res: Response;
  try {
    res = await fetchWithoutRedirect(url, { headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000) });
  } catch {
    // A transport failure does not prove that credentials were rejected.
    if (signed) authCache = null;
    if (!signed || opts.requireAuth) throw new KalshiError("Kalshi network failure", -1);
    // Public research reads may recover without credentials. Never retry a
    // private/auth-required read anonymously.
    try {
      res = await fetchWithoutRedirect(url, { headers: { Accept: "application/json" }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000) });
      signed = false;
    } catch {
      throw new KalshiError("Kalshi network failure", -1);
    }
  }
  if ((res.status === 401 || res.status === 403) && signed && !opts.requireAuth) {
    // Key rejected: fall back to public market data so the desk keeps working, and report it.
    authCache = { state: "rejected", checkedAt: Date.now() };
    const retry = await fetchWithoutRedirect(url, { headers: { Accept: "application/json" }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!retry.ok) throw new KalshiError(`Kalshi HTTP ${retry.status}`, retry.status);
    return { body: (await retry.json()) as T, url, signed: false };
  }
  if (!res.ok) throw new KalshiError(`Kalshi HTTP ${res.status}`, res.status);
  return { body: (await res.json()) as T, url, signed };
}

function freshAuthState(): KalshiAuthState | null {
  if (!resolveProductionCredentials()) return "not_configured";
  if (authCache && Date.now() - authCache.checkedAt < (authCache.state === "authenticated" ? 5 * 60_000 : 30_000)) return authCache.state;
  return null;
}

/** Verifies the configured key against an authenticated read-only endpoint. Concurrent checks share a refresh. */
export async function checkKalshiAuth(): Promise<KalshiAuthState> {
  const cached = freshAuthState();
  if (cached) return cached;
  if (authRefresh) return authRefresh;
  const request = refreshKalshiAuth();
  authRefresh = request;
  try { return await request; }
  finally { if (authRefresh === request) authRefresh = null; }
}

/** The public quote response must not wait for private credential diagnostics.
 * Expired verification is never presented as current; a later snapshot reports
 * the completed check or its failure. No new balance data is exposed.
 */
export function readKalshiAuthStatus(): KalshiAuthStatus {
  const cached = freshAuthState();
  if (cached) return cached;
  if (!authRefresh) void checkKalshiAuth().catch(() => {
    authCache = { state: "unavailable", checkedAt: Date.now() };
  });
  return "checking";
}

async function refreshKalshiAuth(): Promise<KalshiAuthState> {
  try {
    // Response body (account balance) is intentionally discarded: only the status is exposed.
    await kalshiGet("/portfolio/balance", { requireAuth: true });
    authCache = { state: "authenticated", checkedAt: Date.now() };
  } catch (e) {
    const status = e instanceof KalshiError ? e.status : -1;
    // Fail closed: never retain a prior authenticated state after any check failure.
    const next: KalshiAuthState =
      status === 0 ? "invalid_key" : status === 401 || status === 403 ? "rejected" : status === 429 ? "rate_limited" : "unavailable";
    authCache = { state: next, checkedAt: Date.now() };
  }
  return authCache.state;
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Fixed, read-only demo balance path. Not a production order client.
 * Server-only; no public RPC or UI is connected to this function.
 */
export async function readDemoBalance(): Promise<
  { status: "unavailable" | "not_configured" | "rate_limited" } |
  { status: "available"; balanceCents: number; portfolioValueCents: number; updatedTimestamp: number }
> {
  const keyId = process.env["KALSHI_DEMO_API_KEY_ID"]?.trim();
  const pem = process.env["KALSHI_DEMO_PRIVATE_KEY"];
  if (!keyId || !pem?.trim()) return { status: "not_configured" };
  // Reject when demo material matches any production/live alias (not only the primary pair).
  if (demoCollidesWithProduction(keyId, pem)) return { status: "unavailable" };
  const path = "/trade-api/v2/portfolio/balance";
  try {
    const auth = await signWithExplicitKey("GET", path, keyId, pem);
    const response = await fetchWithoutRedirect(KALSHI_DEMO_READ_HOST + path, {
      method: "GET", headers: { Accept: "application/json", ...auth },
      redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429) return { status: "rate_limited" };
    if (!response.ok) return { status: "unavailable" };
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return { status: "unavailable" };
    const d = data as Record<string, unknown>;
    const valid = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
    if (!valid(d["balance"]) || !valid(d["portfolio_value"]) || !valid(d["updated_ts"]) || d["updated_ts"] === 0) return { status: "unavailable" };
    return { status: "available", balanceCents: d["balance"], portfolioValueCents: d["portfolio_value"], updatedTimestamp: d["updated_ts"] };
  } catch {
    return { status: "unavailable" };
  }
}


export type TradingOrderInput = {
  mode: "demo" | "live";
  ticker: string;
  side: "YES" | "NO";
  count: number;
  priceCents: number;
  clientOrderId: string;
  confirmLive: boolean;
  /** Entry buys the requested outcome; exit sells it with reduce-only semantics. */
  orderKind?: "entry" | "exit";
};

export type TradingOrderReceipt = {
  mode: "demo" | "live";
  ticker: string;
  orderId: string;
  fillCount: string;
  remainingCount: string;
  averageFillPrice: string | null;
  clientOrderId: string;
  processedAt: number;
};

function orderHost(mode: TradingOrderInput["mode"]): string {
  return mode === "demo" ? "https://external-api.demo.kalshi.co" : "https://external-api.kalshi.com";
}

function orderCredentials(mode: TradingOrderInput["mode"]): { keyId: string; pem: string } | null {
  if (mode === "demo") {
    const keyId = process.env["KALSHI_DEMO_API_KEY_ID"]?.trim();
    const pem = process.env["KALSHI_DEMO_PRIVATE_KEY"]?.replace(/\\n/g, "\n").trim();
    if (!keyId || !pem || demoCollidesWithProduction(keyId, pem)) return null;
    return { keyId, pem };
  }
  return resolveProductionCredentials();
}

function isOrderTicker(ticker: string): boolean {
  return /^KX(BTC|ETH|SOL|XRP|DOGE)15M-[A-Z0-9-]{1,80}$/.test(ticker);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Places an explicitly reviewed immediate-or-cancel order. This function is server-only.
 * It never falls back between demo and production credentials.
 */
/** Authenticated market-data read against the same demo/live account as an order. */
export async function kalshiGetForMode<T>(mode: "demo" | "live", path: string): Promise<{ body: T; url: string; signed: boolean }> {
  const full = KALSHI_PREFIX + path;
  const url = (mode === "demo" ? KALSHI_DEMO_READ_HOST : KALSHI_HOST) + full;
  const credentials = orderCredentials(mode);
  if (!credentials) throw new KalshiError("Trading credentials unavailable", 503);
  let response: Response;
  try {
    const auth = await signWithExplicitKey("GET", full, credentials.keyId, credentials.pem);
    response = await fetchWithoutRedirect(url, {
      method: "GET",
      headers: { Accept: "application/json", ...auth },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new KalshiError("Kalshi market read failed", 502);
  }
  if (response.status === 401 || response.status === 403) {
    throw new KalshiError("Kalshi credentials rejected", response.status);
  }
  if (!response.ok) throw new KalshiError("Kalshi market read rejected", response.status);
  return { body: (await response.json()) as T, url, signed: true };
}

export async function placeKalshiOrder(input: TradingOrderInput): Promise<TradingOrderReceipt> {
  if (!isOrderTicker(input.ticker) || !isUuid(input.clientOrderId)) {
    throw new KalshiError("Invalid trading request", 400);
  }
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > 1000) {
    throw new KalshiError("Invalid contract count", 400);
  }
  if (!Number.isSafeInteger(input.priceCents) || input.priceCents < 1 || input.priceCents > 99) {
    throw new KalshiError("Invalid contract price", 400);
  }
  if (input.mode === "live" && !input.confirmLive) {
    throw new KalshiError("Live order confirmation required", 400);
  }

  const allowed = input.mode === "demo" ? canPlaceDemoOrders() : canPlaceLiveOrders();
  if (!allowed) {
    throw new KalshiError(
      input.mode === "demo" ? "Demo trading is not configured" : "Live trading is not armed",
      403,
    );
  }

  const credentials = orderCredentials(input.mode);
  if (!credentials) throw new KalshiError("Trading credentials unavailable", 503);

  const path = KALSHI_PREFIX + "/portfolio/events/orders";
  const auth = await signWithExplicitKey("POST", path, credentials.keyId, credentials.pem);
  // Kalshi quotes event markets from the YES leg. Buying NO is an ask on YES at 1 - NO price.
  const yesPriceCents = input.side === "YES" ? input.priceCents : 100 - input.priceCents;
  const orderKind = input.orderKind ?? "entry";
  const payload = {
    ticker: input.ticker,
    client_order_id: input.clientOrderId,
    // Kalshi quotes the binary market from the YES book: bid buys YES / sells NO;
    // ask sells YES / buys NO. Exit orders are always reduce-only IOC orders.
    side: orderKind === "exit"
      ? (input.side === "YES" ? "ask" : "bid")
      : (input.side === "YES" ? "bid" : "ask"),
    count: input.count.toFixed(2),
    price: (yesPriceCents / 100).toFixed(4),
    time_in_force: "immediate_or_cancel",
    self_trade_prevention_type: "taker_at_cross",
    post_only: false,
    cancel_order_on_pause: true,
    reduce_only: orderKind === "exit",
    subaccount: 0,
    exchange_index: 0,
  };

  let response: Response;
  try {
    response = await fetchWithoutRedirect(orderHost(input.mode) + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify(payload),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new KalshiError("Order status unknown; check Kalshi order history before retrying", 502);
  }

  if (response.status === 401 || response.status === 403) {
    throw new KalshiError("Kalshi credentials rejected", response.status);
  }
  if (!response.ok) {
    throw new KalshiError("Kalshi rejected the order", response.status);
  }

  const raw: unknown = await response.json().catch(() => null);
  if (!raw || typeof raw !== "object") throw new KalshiError("Kalshi returned an invalid order receipt", 502);
  const body = raw as Record<string, unknown>;
  if (typeof body["order_id"] !== "string" || typeof body["fill_count"] !== "string" || typeof body["remaining_count"] !== "string") {
    throw new KalshiError("Kalshi returned an incomplete order receipt", 502);
  }

  const rawAverageFill = typeof body["average_fill_price"] === "string" ? body["average_fill_price"] : null;
  // V2 quotes prices from the YES leg. Convert NO fills back to the
  // user's requested contract price before storing risk and P&L.
  const averageFillPrice = rawAverageFill == null || input.side === "YES"
    ? rawAverageFill
    : (() => {
        const yesLeg = Number(rawAverageFill);
        return Number.isFinite(yesLeg) ? (1 - yesLeg).toFixed(4) : null;
      })();

  return {
    mode: input.mode,
    ticker: input.ticker,
    orderId: body["order_id"],
    fillCount: body["fill_count"],
    remainingCount: body["remaining_count"],
    averageFillPrice,
    clientOrderId: input.clientOrderId,
    processedAt: typeof body["ts_ms"] === "number" ? body["ts_ms"] : Date.now(),
  };
}
