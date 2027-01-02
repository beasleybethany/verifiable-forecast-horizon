// An additional isolated evidence lane; not a replacement for the release smoke gates.
export const ROUTES = Object.freeze([
  "/",
  "/desk/markets",
  "/desk/prediction-engine",
  "/desk/minute-intelligence",
  "/desk/track-record",
  "/desk/research-laboratory",
  "/desk/paper-trading-ev",
  "/desk/evidence-archive",
  "/desk/system-health",
  "/desk/ai-research-assistant",
  "/desk/alerts-notifications",
  "/methodology",
  "/desk/settings",
  "/desk/owner-administration",
]);
export const CHROMIUM_VIEWPORTS = Object.freeze([
  [320, 568],
  [375, 667],
  [390, 844],
  [393, 852],
  [430, 932],
  [768, 1024],
  [1024, 768],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
]);
export const REPRESENTATIVE_VIEWPORTS = Object.freeze([
  [375, 667],
  [430, 932],
  [1440, 900],
]);
export const ENGINES = Object.freeze(["chromium", "firefox", "webkit"]);
export const AXE_TAGS = Object.freeze(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
const profiles = Object.freeze({
  chromium: "Playwright Chromium (not a real mobile device or Microsoft Edge)",
  firefox: "Playwright Firefox, narrow CSS viewport only (no mobile UA emulation)",
  webkit: "Playwright WebKit on Linux (not real Safari/iPhone Safari)",
});
export function auditPlan(engine) {
  if (!ENGINES.includes(engine)) throw Error(`Unsupported browser engine: ${engine}`);
  const viewports = engine === "chromium" ? CHROMIUM_VIEWPORTS : REPRESENTATIVE_VIEWPORTS;
  return viewports.flatMap(([width, height]) =>
    ROUTES.map((path) => ({
      engine,
      browserProfile: profiles[engine],
      path,
      width,
      height,
      viewportProfile: width <= 430 ? "phone-size" : width <= 1024 ? "tablet-size" : "desktop-size",
      isMobile: engine !== "firefox" && width <= 1024,
      hasTouch: engine !== "firefox" && width <= 1024,
      // Full viewport coverage in Chromium, with accessibility/interactions sampled at
      // one small phone and one desktop size. All other engines are representative only.
      extendedChecks: width === 375 || width === 1440,
    })),
  );
}
export function isolatedBase(value, { fixtureHttps = false } = {}) {
  const base = new URL(value);
  if (
    base.protocol !== (fixtureHttps ? "https:" : "http:") ||
    base.hostname !== "127.0.0.1" ||
    !base.port ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  ) {
    throw Error("Extended audit requires the explicit configured loopback origin only");
  }
  return base;
}
export function safeRequestDisposition(base, rawUrl, method) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return "BLOCK_INVALID_URL";
  }
  if (url.origin !== base.origin) return "BLOCK_EXTERNAL_ORIGIN";
  if (!["GET", "HEAD"].includes(method)) return "BLOCK_NON_READ_METHOD";
  // No worker, alert test, auth callback, or order endpoints may be reached, even by GET.
  if (
    /^\/(?:api\/(?:public\/worker|worker|alerts\/test|auth|orders?|trade|trading)|auth)(?:\/|$)/i.test(
      url.pathname,
    )
  )
    return "BLOCK_PROTECTED_PATH";
  return "ALLOW_LOCAL_READ";
}
export function transportEvidence(base, actual, engine) {
  let url = null;
  try {
    if (actual) url = new URL(actual);
  } catch {
    /* unavailable */
  }
  const matched = url?.origin === base.origin;
  const localTls = base.protocol === "https:";
  return {
    browserEngine: engine,
    actualOrigin: url?.origin ?? null,
    navigationMatchesOrigin: matched,
    transport: url?.protocol ?? null,
    tlsVerification: localTls ? Boolean(matched && url?.protocol === "https:") : null,
    tlsStatus: localTls
      ? matched
        ? "VERIFIED_LOCAL_EPHEMERAL_FIXTURE_CA"
        : "UNVERIFIED_LOCAL_HTTPS"
      : "NOT_APPLICABLE_LOCAL_HTTP",
    httpsVerificationDisabled: false,
  };
}
export function sanitizeUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`.slice(0, 180);
  } catch {
    return "unavailable";
  }
}
