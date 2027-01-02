import { createHash } from "node:crypto";
import { sanitizeUrl } from "./extended_audit_plan.mjs";

export const normalizeControlLabel = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
export function matchingSummaryIndices(labels, desired) {
  const exact = normalizeControlLabel(desired);
  return labels.flatMap((label, index) => (normalizeControlLabel(label) === exact ? [index] : []));
}
export function matchesJourneyUrl(raw, origin, path) {
  try {
    const url = new URL(raw);
    return url.origin === origin && url.pathname === path;
  } catch {
    return false;
  }
}

// Unknown errors are actionable, even if the timing coincides with the axe harness.
// Only browser resource errors attributable to a recorded external request denial
// are classified as expected offline fixture events. No raw console bodies saved.
export function consoleEvidence({ message, location, phase, blocked }) {
  const raw = String(message ?? "");
  const source = sanitizeUrl(location?.url);
  const resourceError =
    /ERR_BLOCKED_BY_CLIENT|blockedbyclient|NS_ERROR_ABORT|Failed to load resource/i.test(raw);
  const matchedBlockedResource =
    source !== "unavailable" &&
    blocked.some((event) => event.kind === "BLOCK_EXTERNAL_ORIGIN" && event.url === source);
  const hints = {
    resourceError,
    csp: /Content Security Policy|CSP|violates.*directive/i.test(raw),
    script: /script/i.test(raw),
    inline: /inline/i.test(raw),
    axe: /axe(?:-core|\.run|\W)/i.test(raw),
    hydration: /hydration|Minified React error/i.test(raw),
  };
  const expected = resourceError && matchedBlockedResource && !hints.hydration && !hints.csp;
  return {
    phase,
    source,
    line: Number.isInteger(location?.lineNumber) ? location.lineNumber : null,
    column: Number.isInteger(location?.columnNumber) ? location.columnNumber : null,
    fingerprint: createHash("sha256").update(raw).digest("hex"),
    hints,
    category: expected
      ? "recorded external resource deliberately blocked"
      : hints.hydration
        ? "react/hydration"
        : hints.csp
          ? "content security policy diagnostic"
          : "unattributed browser console error",
    actionable: !expected,
  };
}

const blockedKeywords = new Set([
  "inline",
  "eval",
  "wasm-eval",
  "trusted-types-sink",
  "trusted-types-policy",
  "none",
]);
const allowedDirectives = new Set([
  "default-src",
  "base-uri",
  "object-src",
  "frame-ancestors",
  "form-action",
  "img-src",
  "style-src",
  "style-src-attr",
  "style-src-elem",
  "font-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
  "connect-src",
  "frame-src",
  "child-src",
  "worker-src",
  "media-src",
  "manifest-src",
  "upgrade-insecure-requests",
  "block-all-mixed-content",
  "require-trusted-types-for",
  "trusted-types",
  "sandbox",
  "navigate-to",
  "prefetch-src",
  "report-uri",
  "report-to",
]);
const errorNames = new Set([
  "Error",
  "TypeError",
  "DOMException",
  "AbortError",
  "NetworkError",
  "SecurityError",
  "ReferenceError",
  "SyntaxError",
  "RangeError",
  "AggregateError",
  "TimeoutError",
]);
const boundedInteger = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const fingerprint = (value) =>
  createHash("sha256")
    .update(String(value ?? ""))
    .digest("hex");

export function safeEventLocation(raw, origin) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (blockedKeywords.has(text)) return { kind: "CSP_KEYWORD", value: text };
  if (text === "about:blank" || text === "about:srcdoc")
    return { kind: "BROWSER_DOCUMENT", value: text };
  try {
    const url = new URL(text);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol)) {
      if (url.origin === origin)
        return { kind: "SAME_ORIGIN", value: `${url.origin}${url.pathname}`.slice(0, 180) };
      return { kind: "EXTERNAL_ORIGIN", value: url.origin };
    }
    return {
      kind: "NON_NETWORK_SCHEME",
      value: ["data:", "blob:", "file:", "about:", "javascript:"].includes(url.protocol)
        ? url.protocol
        : "other",
    };
  } catch {
    return { kind: "UNAVAILABLE", value: null };
  }
}
function safeDirective(value) {
  const first = String(value ?? "")
    .trim()
    .split(/\s+/)[0];
  return allowedDirectives.has(first) ? first : "UNAVAILABLE";
}
export function securityPolicyEvidence(event, { origin, phase, elapsedMs, frameUrl }) {
  // Do not save originalPolicy, sample, referrer or raw blocked URI.
  return {
    phase,
    elapsedMs: boundedInteger(elapsedMs),
    frame: safeEventLocation(frameUrl, origin),
    effectiveDirective: safeDirective(event?.effectiveDirective),
    violatedDirective: safeDirective(event?.violatedDirective),
    blocked: safeEventLocation(event?.blockedURI, origin),
    source: safeEventLocation(event?.sourceFile, origin),
    document: safeEventLocation(event?.documentURI, origin),
    disposition: ["enforce", "report"].includes(event?.disposition)
      ? event.disposition
      : "UNAVAILABLE",
    status: boundedInteger(event?.statusCode),
    line: boundedInteger(event?.lineNumber),
    column: boundedInteger(event?.columnNumber),
  };
}
function referencedLocations(text, origin) {
  const urls = String(text ?? "").match(/(?:https?|wss?):\/\/[^\s'"<>),\]}]+/gi) ?? [];
  const found = [];
  const seen = new Set();
  for (const raw of urls) {
    // Stack lines may include :line:column on the URL path; keep the route only.
    const location = safeEventLocation(raw.replace(/:\d+(?::\d+)?$/, ""), origin);
    const key = JSON.stringify(location);
    if (!seen.has(key)) {
      seen.add(key);
      found.push(location);
    }
    if (found.length >= 8) break;
  }
  return found;
}
export function pageErrorEvidence(error, { origin, phase, elapsedMs }) {
  const name = String(error?.name ?? ""),
    message = String(error?.message ?? ""),
    stack = String(error?.stack ?? "");
  const combined = `${name}\n${message}`;
  const hints = {
    fetch: /Fetch API cannot load|failed to fetch|fetch resource|NetworkError|Load failed/i.test(
      combined,
    ),
    cancellation: /AbortError|abort|cancel/i.test(combined),
    hydration: /hydration|Minified React error/i.test(combined),
  };
  const cause = error?.cause;
  return {
    phase,
    elapsedMs: boundedInteger(elapsedMs),
    name: errorNames.has(name) ? name : "UNCLASSIFIED_ERROR_NAME",
    category: hints.fetch
      ? "FETCH_FAILURE"
      : hints.cancellation
        ? "CANCELLATION_HINT"
        : hints.hydration
          ? "HYDRATION_HINT"
          : "UNCLASSIFIED_PAGE_EXCEPTION",
    hints,
    fingerprint: fingerprint(combined),
    stackFingerprint: stack ? fingerprint(stack) : null,
    locations: referencedLocations(combined, origin),
    stackLocations: referencedLocations(stack, origin),
    cause: cause
      ? {
          name: errorNames.has(cause.name) ? cause.name : "UNCLASSIFIED_ERROR_NAME",
          fingerprint: fingerprint(`${String(cause.name ?? "")}\n${String(cause.message ?? "")}`),
          locations: referencedLocations(cause.message, origin),
        }
      : null,
    actionable: true,
  };
}
export function correlateCancelledRequests(exception, localFailures) {
  const urls = new Set(
    (exception.locations ?? []).filter((loc) => loc.kind === "SAME_ORIGIN").map((loc) => loc.value),
  );
  const candidates = localFailures.filter(
    (failure) =>
      failure.failure === "aborted or cancelled" &&
      Number.isInteger(failure.id) &&
      Number.isFinite(failure.elapsedMs) &&
      Number.isFinite(exception.elapsedMs) &&
      Math.abs(failure.elapsedMs - exception.elapsedMs) <= 1000,
  );
  const exact = candidates.filter((failure) => urls.has(failure.url));
  const selected = exact.length ? exact : candidates;
  return {
    kind: exact.length
      ? "EXACT_PATH_AND_TIME_CANDIDATE"
      : selected.length
        ? "TEMPORAL_CANDIDATE_ONLY"
        : "NONE",
    causalAttributionVerified: false,
    requests: selected.slice(0, 8).map((failure) => ({
      id: failure.id,
      path: failure.url,
      startPhase: failure.startPhase,
      failurePhase: failure.phase,
      deltaMs: failure.elapsedMs - exception.elapsedMs,
    })),
  };
}

export function compareSyntheticAxeControl(realErrors, controlErrors) {
  const real = realErrors.filter(
    (error) => error.phase === "axe" && error.category === "content security policy diagnostic",
  );
  const control = controlErrors.filter(
    (error) =>
      error.phase === "synthetic-axe" && error.category === "content security policy diagnostic",
  );
  const matches = [
    ...new Set(
      real
        .map((error) => error.fingerprint)
        .filter((value) => control.some((error) => error.fingerprint === value)),
    ),
  ];
  return {
    attributionStatus: matches.length
      ? "IDENTICAL_CSP_FINGERPRINT_REPRODUCED_WITHOUT_APP_CODE"
      : "NOT_REPRODUCED",
    matchingFingerprints: matches,
    gateExemption: false,
  };
}
export const evidenceDigest = fingerprint;
