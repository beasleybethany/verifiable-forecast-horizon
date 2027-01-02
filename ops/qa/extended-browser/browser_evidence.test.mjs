import test from "node:test";
import assert from "node:assert/strict";
import { matchingSummaryIndices, matchesJourneyUrl, consoleEvidence } from "./browser_evidence.mjs";

test("normalizes leading JSX icon spacing while retaining exact disclosure allowlist", () => {
  assert.deepEqual(
    matchingSummaryIndices(
      [
        " More ",
        " Why no signal?",
        "Why no signal? (different)",
        "\nForecast evidence\n and comparison ",
      ],
      "Why no signal?",
    ),
    [1],
  );
  assert.deepEqual(matchingSummaryIndices([" More ", "More"], "More"), [0, 1]);
  assert.deepEqual(matchingSummaryIndices(["Why this signal?"], "Why no signal?"), []);
});
test("wait predicates tolerate expected hash navigation but never foreign origin or wrong route", () => {
  assert.equal(
    matchesJourneyUrl("http://127.0.0.1:4186/#workspace-main", "http://127.0.0.1:4186", "/"),
    true,
  );
  assert.equal(
    matchesJourneyUrl(
      "https://127.0.0.1:4443/methodology",
      "https://127.0.0.1:4443",
      "/methodology",
    ),
    true,
  );
  assert.equal(
    matchesJourneyUrl(
      "http://127.0.0.1:4186/methodology",
      "https://127.0.0.1:4443",
      "/methodology",
    ),
    false,
  );
  assert.equal(
    matchesJourneyUrl("http://127.0.0.1:4186/methodology", "http://127.0.0.1:4186", "/"),
    false,
  );
});
test("an unknown error during axe remains actionable and raw text is not retained", () => {
  const result = consoleEvidence({
    message: "unclassified fixture secret=123",
    location: { url: "" },
    phase: "axe",
    blocked: [],
  });
  assert.equal(result.actionable, true);
  assert.equal(result.phase, "axe");
  assert.equal(result.source, "unavailable");
  assert.match(result.fingerprint, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(result).includes("secret=123"));
});
test("only a matching recorded external resource denial is non-actionable, never an unattributed resource or CSP error", () => {
  const blocked = [{ kind: "BLOCK_EXTERNAL_ORIGIN", url: "https://fonts.googleapis.com/css2" }];
  const font = consoleEvidence({
    message: "Failed to load resource: net::ERR_BLOCKED_BY_CLIENT",
    location: { url: "https://fonts.googleapis.com/css2?secret=placeholder" },
    phase: "navigation",
    blocked,
  });
  assert.equal(font.actionable, false);
  assert.equal(
    consoleEvidence({
      message: "Failed to load resource",
      location: { url: "http://127.0.0.1:4186/assets/app.js" },
      phase: "navigation",
      blocked,
    }).actionable,
    true,
  );
  const csp = consoleEvidence({
    message:
      "Refused to execute inline script because it violates the Content Security Policy directive",
    location: { url: "" },
    phase: "axe",
    blocked,
  });
  assert.equal(csp.actionable, true);
  assert.equal(csp.hints.csp, true);
  assert.equal(csp.hints.inline, true);
  assert.equal(
    consoleEvidence({
      message: "Minified React error Failed to load resource",
      location: { url: "https://fonts.googleapis.com/css2" },
      phase: "axe",
      blocked,
    }).actionable,
    true,
  );
});

// CSP and cancellation instrumentation never stores raw policy, samples, tokens,
// or exception bodies and never turns a temporal correlation into an exemption.
import {
  securityPolicyEvidence,
  safeEventLocation,
  pageErrorEvidence,
  correlateCancelledRequests,
} from "./browser_evidence.mjs";
const origin = "https://127.0.0.1:4443";
test("CSP evidence preserves only safe directive and blocked/source classifications", () => {
  const evidence = securityPolicyEvidence(
    {
      effectiveDirective: "frame-src",
      violatedDirective: "frame-src 'self' private-token",
      blockedURI: "https://outside.invalid/private-body?secret=x",
      documentURI: origin + "/methodology?token=x",
      sourceFile: origin + "/assets/app.js?token=y",
      originalPolicy: "private-policy",
      sample: "private-code",
      referrer: "private-referrer",
      disposition: "enforce",
      statusCode: 200,
      lineNumber: 3,
      columnNumber: 4,
    },
    { origin, phase: "axe", elapsedMs: 522, frameUrl: origin + "/" },
  );
  assert.equal(evidence.effectiveDirective, "frame-src");
  assert.equal(evidence.violatedDirective, "frame-src");
  assert.deepEqual(evidence.blocked, { kind: "EXTERNAL_ORIGIN", value: "https://outside.invalid" });
  assert.equal(evidence.source.value, origin + "/assets/app.js");
  assert.equal(evidence.document.value, origin + "/methodology");
  assert.equal(evidence.phase, "axe");
  assert.equal(evidence.disposition, "enforce");
  assert.ok(!/private|token|secret/.test(JSON.stringify(evidence)));
  assert.deepEqual(safeEventLocation("inline", origin), { kind: "CSP_KEYWORD", value: "inline" });
  assert.deepEqual(safeEventLocation("data:text/html,private", origin), {
    kind: "NON_NETWORK_SCHEME",
    value: "data:",
  });
});
test("pageerror evidence classifies fetch and preserves safe same-origin paths and cause hashes, still actionable", () => {
  const evidence = pageErrorEvidence(
    {
      name: "Fetch API cannot load https",
      message: `Fetch API cannot load ${origin}/_serverFn/abc?secret=x`,
      stack: `private text at ${origin}/assets/app.js:1:2`,
      cause: { name: "AbortError", message: "private cause" },
    },
    { origin, phase: "interaction:history-back", elapsedMs: 900 },
  );
  assert.equal(evidence.name, "UNCLASSIFIED_ERROR_NAME");
  assert.equal(evidence.category, "FETCH_FAILURE");
  assert.equal(evidence.actionable, true);
  assert.equal(evidence.locations[0].value, origin + "/_serverFn/abc");
  assert.equal(evidence.stackLocations[0].value, origin + "/assets/app.js");
  assert.equal(evidence.cause.name, "AbortError");
  assert.ok(!/private|secret/.test(JSON.stringify(evidence)));
  assert.match(evidence.fingerprint, /^[\da-f]{64}$/);
});
test("path/time cancellation correlation is explicit and not treated as causal proof", () => {
  const exception = {
    elapsedMs: 1000,
    locations: [{ kind: "SAME_ORIGIN", value: origin + "/_serverFn/abc" }],
  };
  const cases = [
    {
      id: 1,
      url: origin + "/_serverFn/abc",
      failure: "aborted or cancelled",
      elapsedMs: 1025,
      startPhase: "hydration",
      phase: "interaction:history-back",
    },
    { id: 2, url: origin + "/_serverFn/def", failure: "aborted or cancelled", elapsedMs: 999 },
    { id: 3, url: origin + "/_serverFn/abc", failure: "failed", elapsedMs: 1001 },
    { id: 4, url: origin + "/_serverFn/abc", failure: "aborted or cancelled", elapsedMs: 3000 },
  ];
  const exact = correlateCancelledRequests(exception, cases);
  assert.equal(exact.kind, "EXACT_PATH_AND_TIME_CANDIDATE");
  assert.equal(exact.causalAttributionVerified, false);
  assert.deepEqual(
    exact.requests.map((x) => x.id),
    [1],
  );
  const time = correlateCancelledRequests({ ...exception, locations: [] }, cases);
  assert.equal(time.kind, "TEMPORAL_CANDIDATE_ONLY");
  assert.deepEqual(
    time.requests.map((x) => x.id),
    [1, 2],
  );
  assert.equal(correlateCancelledRequests({ ...exception, elapsedMs: 9000 }, cases).kind, "NONE");
});

import { compareSyntheticAxeControl } from "./browser_evidence.mjs";
test("synthetic control attribution requires identical CSP fingerprint and correct phases, never exempts gate", () => {
  const actual = [
    { phase: "axe", category: "content security policy diagnostic", fingerprint: "same" },
    {
      phase: "navigation",
      category: "content security policy diagnostic",
      fingerprint: "wrong-phase",
    },
  ];
  const control = [
    { phase: "synthetic-axe", category: "content security policy diagnostic", fingerprint: "same" },
    {
      phase: "synthetic-axe",
      category: "content security policy diagnostic",
      fingerprint: "wrong-phase",
    },
  ];
  assert.deepEqual(compareSyntheticAxeControl(actual, control), {
    attributionStatus: "IDENTICAL_CSP_FINGERPRINT_REPRODUCED_WITHOUT_APP_CODE",
    matchingFingerprints: ["same"],
    gateExemption: false,
  });
  assert.equal(
    compareSyntheticAxeControl(actual, [{ ...control[0], phase: "synthetic-navigation" }])
      .attributionStatus,
    "NOT_REPRODUCED",
  );
});
