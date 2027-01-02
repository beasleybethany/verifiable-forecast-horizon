import test from "node:test";
import assert from "node:assert/strict";
import {
  auditPlan,
  CHROMIUM_VIEWPORTS,
  ROUTES,
  ENGINES,
  isolatedBase,
  safeRequestDisposition,
  transportEvidence,
  sanitizeUrl,
} from "./extended_audit_plan.mjs";

test("all 14 signed-out shells are tested at exactly the 10 requested Chromium viewports", () => {
  assert.equal(ROUTES.length, 14);
  assert.deepEqual(CHROMIUM_VIEWPORTS, [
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
  const plan = auditPlan("chromium");
  assert.equal(plan.length, 140);
  assert.equal(new Set(plan.map((row) => `${row.path}:${row.width}:${row.height}`)).size, 140);
  for (const pair of CHROMIUM_VIEWPORTS)
    assert.equal(plan.filter((row) => row.width === pair[0] && row.height === pair[1]).length, 14);
  assert.equal(plan.filter((row) => row.extendedChecks).length, 28);
});
test("Firefox and WebKit are honestly labeled representative engine checks, not real Safari or Edge", () => {
  assert.deepEqual(ENGINES, ["chromium", "firefox", "webkit"]);
  for (const engine of ["firefox", "webkit"]) {
    const plan = auditPlan(engine);
    assert.equal(plan.length, 42);
    assert.equal(new Set(plan.map((row) => row.path)).size, 14);
    assert.equal(plan.filter((row) => row.extendedChecks).length, 28);
  }
  assert.ok(auditPlan("firefox").every((row) => !row.isMobile && !row.hasTouch));
  assert.ok(auditPlan("webkit").every((row) => row.browserProfile.includes("not real Safari")));
  assert.throws(() => auditPlan("safari"));
});
test("only 127.0.0.1 explicit HTTP origins without credentials/path/query are accepted", () => {
  for (const raw of [
    "https://127.0.0.1:4186",
    "https://horizon-observatory.onrender.com",
    "http://localhost:4186",
    "http://127.0.0.1:4186/path",
    "http://127.0.0.1:4186/?token=fixture",
    "http://127.0.0.1:4186/#x",
    "http://user:secret@127.0.0.1:4186",
    "http://127.0.0.1",
  ])
    assert.throws(() => isolatedBase(raw));
  assert.equal(isolatedBase("http://127.0.0.1:4186/").origin, "http://127.0.0.1:4186");
});
test("network policy denies external origins, writes, workers, trade, alerts and auth routes", () => {
  const base = isolatedBase("http://127.0.0.1:4186/");
  for (const url of [
    "https://example.invalid",
    "https://horizon-observatory.onrender.com",
    "http://127.0.0.1:4187/",
    "ws://127.0.0.1:4186/",
    "https://fonts.googleapis.com/css",
  ])
    assert.equal(safeRequestDisposition(base, url, "GET"), "BLOCK_EXTERNAL_ORIGIN");
  for (const verb of ["POST", "PATCH", "DELETE", "PUT", "OPTIONS"])
    assert.equal(safeRequestDisposition(base, `${base.origin}/`, verb), "BLOCK_NON_READ_METHOD");
  for (const path of [
    "/api/worker",
    "/api/public/worker",
    "/api/alerts/test",
    "/api/auth/callback",
    "/api/orders",
    "/api/trading",
    "/auth/callback",
  ])
    assert.equal(safeRequestDisposition(base, base.origin + path, "GET"), "BLOCK_PROTECTED_PATH");
  for (const path of ROUTES)
    assert.equal(safeRequestDisposition(base, base.origin + path, "GET"), "ALLOW_LOCAL_READ");
  assert.equal(
    safeRequestDisposition(base, `${base.origin}/assets/x.js`, "HEAD"),
    "ALLOW_LOCAL_READ",
  );
  assert.equal(safeRequestDisposition(base, "invalid", "GET"), "BLOCK_INVALID_URL");
});
test("local HTTP sets TLS verification not-applicable and retains actual engine/origin evidence", () => {
  const base = isolatedBase("http://127.0.0.1:4186/");
  const evidence = transportEvidence(base, `${base.origin}/desk/markets`, "webkit");
  assert.equal(evidence.browserEngine, "webkit");
  assert.equal(evidence.tlsVerification, null);
  assert.equal(evidence.tlsStatus, "NOT_APPLICABLE_LOCAL_HTTP");
  assert.equal(evidence.navigationMatchesOrigin, true);
  assert.equal(evidence.httpsVerificationDisabled, false);
  assert.equal(
    transportEvidence(base, "https://horizon-observatory.onrender.com/", "chromium")
      .navigationMatchesOrigin,
    false,
  );
  assert.equal(transportEvidence(base, undefined, "firefox").navigationMatchesOrigin, false);
  assert.equal(
    sanitizeUrl("https://example.invalid/path?token=sensitive#secret"),
    "https://example.invalid/path",
  );
});

test("WebKit fixture permits explicit HTTPS loopback only; never external or mismatched transport", () => {
  const base = isolatedBase("https://127.0.0.1:4443/", { fixtureHttps: true });
  for (const url of [
    "http://127.0.0.1:4186/",
    "https://horizon-observatory.onrender.com/",
    "https://localhost:4443/",
    "https://127.0.0.1:4443/path",
  ])
    assert.throws(() => isolatedBase(url, { fixtureHttps: true }));
  assert.equal(
    safeRequestDisposition(base, "https://127.0.0.1:4443/assets/app.js", "GET"),
    "ALLOW_LOCAL_READ",
  );
  assert.equal(
    safeRequestDisposition(base, "http://127.0.0.1:4186/assets/app.js", "GET"),
    "BLOCK_EXTERNAL_ORIGIN",
  );
  const ok = transportEvidence(base, "https://127.0.0.1:4443/methodology", "webkit");
  assert.equal(ok.tlsVerification, true);
  assert.equal(ok.tlsStatus, "VERIFIED_LOCAL_EPHEMERAL_FIXTURE_CA");
  assert.equal(ok.httpsVerificationDisabled, false);
  assert.equal(transportEvidence(base, "http://127.0.0.1:4186/", "webkit").tlsVerification, false);
});
