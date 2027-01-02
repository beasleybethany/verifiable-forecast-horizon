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
