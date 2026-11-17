// Server-only Kalshi client. Signs every request with the account's API key (Ed25519, or RSA-PSS / SHA-256)
// when KALSHI_API_KEY_ID + KALSHI_PRIVATE_KEY are configured; read-only endpoints only.

export const KALSHI_HOST = "https://api.elections.kalshi.com";
export const KALSHI_PREFIX = "/trade-api/v2";

export type KalshiAuthState = "authenticated" | "rejected" | "not_configured" | "invalid_key";

let cachedKey: { pem: string; key: CryptoKey; alg: "Ed25519" | "RSA-PSS" } | null = null;
let authCache: { state: KalshiAuthState; checkedAt: number } | null = null;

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
  const pem = pemRaw.replace(/\\n/g, "\n");
  const isPkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
  const body = pem.replace(/-----(BEGIN|END)[^-]*-----/g, "").replace(/[^A-Za-z0-9+/=]/g, "");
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
  const keyId = process.env["KALSHI_API_KEY_ID"];
  const pem = process.env["KALSHI_PRIVATE_KEY"];
  if (!keyId || !pem) return null;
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

export class KalshiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** GET a Kalshi endpoint (path relative to /trade-api/v2). Signs when a key is configured. */
export async function kalshiGet<T>(path: string, opts: { requireAuth?: boolean } = {}): Promise<{ body: T; url: string; signed: boolean }> {
  const full = KALSHI_PREFIX + path;
  const url = KALSHI_HOST + full;
  let headers: Record<string, string> = { Accept: "application/json" };
  let signed = false;
  const state = authCache?.state;
  const useAuth = opts.requireAuth || state === undefined || state === "authenticated";
  if (useAuth) {
    try {
      const h = await signedHeaders("GET", full);
      if (h) { headers = { ...headers, ...h }; signed = true; }
    } catch {
      authCache = { state: "invalid_key", checkedAt: Date.now() };
      if (opts.requireAuth) throw new KalshiError("Kalshi private key could not be read", 0);
    }
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (res.status === 401 && signed && !opts.requireAuth) {
    // Key rejected: fall back to public market data so the desk keeps working, and report it.
    authCache = { state: "rejected", checkedAt: Date.now() };
    const retry = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!retry.ok) throw new KalshiError(`Kalshi HTTP ${retry.status}`, retry.status);
    return { body: (await retry.json()) as T, url, signed: false };
  }
  if (!res.ok) throw new KalshiError(`Kalshi HTTP ${res.status}`, res.status);
  return { body: (await res.json()) as T, url, signed };
}

/** Verifies the configured key against an authenticated read-only endpoint. Cached for 5 minutes. */
export async function checkKalshiAuth(): Promise<KalshiAuthState> {
  if (!process.env["KALSHI_API_KEY_ID"] || !process.env["KALSHI_PRIVATE_KEY"]) return "not_configured";
  if (authCache && Date.now() - authCache.checkedAt < 5 * 60_000) return authCache.state;
  try {
    // Response body (account balance) is intentionally discarded: only the status is exposed.
    await kalshiGet("/portfolio/balance", { requireAuth: true });
    authCache = { state: "authenticated", checkedAt: Date.now() };
  } catch (e) {
    const status = e instanceof KalshiError ? e.status : -1;
    authCache = { state: status === 0 ? "invalid_key" : status === 401 || status === 403 ? "rejected" : (authCache?.state ?? "rejected"), checkedAt: Date.now() };
  }
  return authCache.state;
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
