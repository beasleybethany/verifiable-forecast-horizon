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
