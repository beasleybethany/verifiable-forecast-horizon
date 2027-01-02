// Layout and safe interactions on the actual built, signed-out app, with no Internet
// connection. Do not run on production or equate engine emulation with real devices.
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import {
  auditPlan,
  isolatedBase,
  safeRequestDisposition,
  transportEvidence,
  sanitizeUrl,
  AXE_TAGS,
} from "./extended_audit_plan.mjs";

import { verifyNetworkIsolation } from "./network_isolation.mjs";
import { installDomObserver, formatDomObservation } from "./browser_dom_observer.mjs";
import {
  consoleEvidence,
  matchingSummaryIndices,
  matchesJourneyUrl,
  securityPolicyEvidence,
  pageErrorEvidence,
  correlateCancelledRequests,
  compareSyntheticAxeControl,
  evidenceDigest,
} from "./browser_evidence.mjs";

const isolationProof = verifyNetworkIsolation(process.env.HORIZON_OUTER_NETNS);
const engine = process.env.HORIZON_EXTENDED_ENGINE ?? "chromium";
const plan = auditPlan(engine);
const base = isolatedBase(process.env.HORIZON_SMOKE_BASE ?? "http://127.0.0.1:4186/", {
  fixtureHttps: engine === "webkit",
});
const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const { AxeBuilder } = process.env.HORIZON_AXE_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_AXE_MODULE).href)
  : require("@axe-core/playwright");
const browser = await playwright[engine].launch({
  headless: true,
  ...(engine === "chromium" ? { args: ["--disable-dev-shm-usage"] } : {}),
});
const browserVersion = browser.version();
const safeDisclosures = Object.freeze({
  "/": ["Why no signal?", "Forecast evidence and comparison"],
  "/desk/prediction-engine": ["Research preview (not a signal)"],
  "/desk/paper-trading-ev": ["Forecast and cost details"],
  "/desk/alerts-notifications": ["Install Horizon on iPhone or iPad"],
});
const failureRows = [];
let checked = 0;
const max = 40;
function addLimited(array, value) {
  if (array.length < max) array.push(value);
}
function normalize(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}
function accessibilityRuleRows(items) {
  return items.map((rule) => ({
    id: rule.id,
    impact: rule.impact ?? null,
    nodes: rule.nodes.length,
    targets: rule.nodes
      .slice(0, 8)
      .map((node) =>
        node.target.map((item) =>
          typeof item === "string" ? item.slice(0, 150) : "nested target",
        ),
      ),
  }));
}
async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
// Passive browser event observer. It records only sanitized fields via the local
// binding; policy enforcement, script execution and app data are unchanged.
async function installCspObserver(page, onEvent) {
  await page.exposeBinding("__horizonAuditCspEvidence", ({ frame }, event) =>
    onEvent(frame.url(), event),
  );
  await page.addInitScript(() => {
    document.addEventListener(
      "securitypolicyviolation",
      (event) => {
        const e = {
          effectiveDirective: event.effectiveDirective,
          violatedDirective: event.violatedDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          documentURI: event.documentURI,
          disposition: event.disposition,
          statusCode: event.statusCode,
          lineNumber: event.lineNumber,
          columnNumber: event.columnNumber,
        };
        if (typeof window.__horizonAuditCspEvidence === "function")
          void window.__horizonAuditCspEvidence(e).catch(() => {});
      },
      true,
    );
  });
}
let controlProbeDone = false;
async function syntheticAxeControl(item, policy, realErrors) {
  const started = Date.now();
  const controlErrors = [],
    cspEvents = [];
  let phase = "synthetic-setup",
    context;
  const evidence = {
    scope: "LOCAL_CI_ISOLATED",
    type: "synthetic-axe-control",
    engine,
    policyDigest: policy ? evidenceDigest(policy) : null,
    fixture:
      "Playwright fulfilled sterile local document with exact observed CSP and no app code; not an app or TLS test",
    gateExemption: false,
  };
  if (!policy) return { ...evidence, status: "NOT_AVAILABLE_NO_OBSERVED_CSP" };
  try {
    context = await browser.newContext({
      viewport: { width: item.width, height: item.height },
      deviceScaleFactor: 1,
      ...(engine === "firefox" ? {} : { isMobile: item.isMobile, hasTouch: item.hasTouch }),
      ignoreHTTPSErrors: false,
      serviceWorkers: "block",
    });
    const url = `${base.origin}/__horizon-audit-sterile-control`;
    await context.route("**/*", async (route) => {
      if (
        route.request().url() === url &&
        route.request().method() === "GET" &&
        route.request().isNavigationRequest()
      ) {
        await route.fulfill({
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "content-security-policy": policy,
          },
          body: "<!doctype html><html lang=en><head><title>Synthetic audit control</title></head><body><main><h1>Synthetic audit control</h1><p>Static HTML; no app code or provider requests.</p><button type=button>Example</button></main></body></html>",
        });
      } else await route.abort("blockedbyclient");
    });
    await context.routeWebSocket("**/*", (socket) =>
      socket.close({ code: 1008, reason: "synthetic isolated audit" }),
    );
    const page = await context.newPage();
    await installCspObserver(page, (frameUrl, event) =>
      addLimited(
        cspEvents,
        securityPolicyEvidence(event, {
          origin: base.origin,
          phase,
          elapsedMs: Date.now() - started,
          frameUrl,
        }),
      ),
    );
    page.on("console", (message) => {
      if (message.type() === "error")
        addLimited(controlErrors, {
          ...consoleEvidence({
            message: message.text(),
            location: message.location(),
            phase,
            blocked: [],
          }),
          elapsedMs: Date.now() - started,
        });
    });
    phase = "synthetic-navigation";
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 5000 });
    if (response?.status() !== 200 || page.url() !== url)
      throw Error("Synthetic fixture unavailable");
    phase = "synthetic-axe";
    await withTimeout(
      new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze(),
      15000,
      "Synthetic Axe timed out",
    );
    await page.waitForTimeout(100); // allow passive CSP event messages to arrive
    return {
      ...evidence,
      status: "COMPLETE",
      consoleErrorsSample: controlErrors,
      cspEventsSample: cspEvents,
      ...compareSyntheticAxeControl(realErrors, controlErrors),
    };
  } catch {
    return {
      ...evidence,
      status: "INCOMPLETE",
      phase,
      consoleErrorsSample: controlErrors,
      cspEventsSample: cspEvents,
    };
  } finally {
    await context?.close();
  }
}
async function measure(page) {
  return page.evaluate(() => {
    const text = (value) =>
      String(value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 90);
    const ancestorHidden = (element) => {
      for (let node = element; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (
          s.display === "none" ||
          s.visibility === "hidden" ||
          s.contentVisibility === "hidden" ||
          node.hidden ||
          node.inert ||
          node.getAttribute("aria-hidden") === "true"
        )
          return true;
      }
      return false;
    };
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || ancestorHidden(element)) return false;
      // A screen-reader-only skip link is separately keyboard checked when focused.
      if (rect.width <= 1 && rect.height <= 1 && !element.matches(":focus")) return false;
      for (let node = element.parentElement; node; node = node.parentElement) {
        if (node.tagName === "DETAILS" && !node.open) {
          const summary = [...node.children].find((child) => child.tagName === "SUMMARY");
          if (!summary?.contains(element)) return false;
        }
      }
      return true;
    };
    const name = (element) => {
      const ids = element.getAttribute("aria-labelledby")?.trim().split(/\s+/) ?? [];
      const labelled = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
      if (text(labelled)) return { value: text(labelled), basis: "aria-labelledby" };
      if (text(element.getAttribute("aria-label")))
        return { value: text(element.getAttribute("aria-label")), basis: "aria-label" };
      const labels = [...(element.labels ?? [])].map((label) => label.textContent).join(" ");
      if (text(labels)) return { value: text(labels), basis: "associated label" };
      if (
        (element.tagName === "SELECT" ||
          element.tagName === "INPUT" ||
          element.tagName === "TEXTAREA") &&
        !["button", "submit", "reset", "image"].includes(element.type)
      ) {
        return { value: text(element.getAttribute("title")), basis: "title only or unavailable" };
      }
      return {
        value: text(
          element.innerText ||
            element.getAttribute("alt") ||
            element.getAttribute("title") ||
            element.value,
        ),
        basis: "visible text/title/alt",
      };
    };
    const inlineText = (element) => {
      // Inline prose is a separate WCAG target-size exception, not a blanket
      // exclusion of links. Standalone links, including solitary paragraph links,
      // are still measured and checked. The exception is reported with its size.
      if (
        element.tagName !== "A" ||
        element.closest("nav") ||
        getComputedStyle(element).display !== "inline"
      )
        return false;
      const prose = element.closest("p,li");
      if (!prose) return false;
      const copy = prose.cloneNode(true);
      for (const link of copy.querySelectorAll("a")) link.remove();
      return text(copy.textContent).length > 1;
    };
    const selector =
      'button, select, input:not([type="hidden"]), textarea, summary, a[href], [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"]';
    const all = [...document.querySelectorAll(selector)];
    const controls = all.filter(visible).map((element) => {
      let target = element;
      if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) {
        const associated = [...(element.labels ?? [])].find(
          (label) =>
            visible(label) &&
            label.getBoundingClientRect().width >= 44 &&
            label.getBoundingClientRect().height >= 44,
        );
        if (associated) target = associated;
      }
      const rect = target.getBoundingClientRect();
      const label = name(element);
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        name: label.value,
        nameBasis: label.basis,
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        below44: rect.width < 44 || rect.height < 44,
        inlineProse: inlineText(element),
        disabled: element.matches(":disabled") || element.getAttribute("aria-disabled") === "true",
        effectiveLabelTarget: target !== element,
      };
    });
    const navigation = performance.getEntriesByType("navigation")[0];
    const root = document.documentElement;
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      clientWidth: root.clientWidth,
      scrollWidth: Math.max(root.scrollWidth, document.body.scrollWidth),
      overflowPx: Math.max(
        0,
        Math.max(root.scrollWidth, document.body.scrollWidth) - root.clientWidth,
      ),
      title: text(document.title),
      heading: text(document.querySelector("main h1,main h2")?.textContent),
      mainLandmarkCount: document.querySelectorAll("main#workspace-main").length,
      controlsCount: controls.length,
      hiddenControlCount: all.length - controls.length,
      controls,
      smallStandalone: controls.filter((control) => !control.inlineProse && control.below44),
      inlineProseLinks: controls.filter((control) => control.inlineProse),
      possiblyUnnamed: controls.filter((control) => !control.name),
      // Do not attribute unstyled HTTP-upgrade artifacts to production UX.
      appliedLocalBuildStylesheets: [...document.styleSheets].flatMap((sheet) => {
        try {
          const url = new URL(sheet.href ?? "", location.href);
          return url.origin === location.origin &&
            /\/assets\/.*\.css$/.test(url.pathname) &&
            sheet.cssRules.length > 0
            ? [url.pathname]
            : [];
        } catch {
          return [];
        }
      }),
      // Navigation timing in offline local fixture only, not a CWV measurement.
      fixtureNavigationTiming: navigation
        ? {
            responseStartMs: navigation.responseStart,
            domContentLoadedMs: navigation.domContentLoadedEventEnd,
            loadEndMs: navigation.loadEventEnd,
          }
        : null,
    };
  });
}
async function safeInteractions(page, path, setPhase) {
  const findings = [];
  setPhase("interaction:keyboard-skip");
  const tab = await page.locator('a[href="#workspace-main"]').first();
  if ((await tab.count()) === 1) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => ({
      label: document.activeElement?.textContent?.trim().slice(0, 80),
      target: document.activeElement?.getAttribute("href"),
    }));
    if (focus.target === "#workspace-main") {
      await page.keyboard.press("Enter");
      const active = await page.evaluate(() => document.activeElement?.id ?? "");
      findings.push({
        control: "Keyboard skip to main content",
        status: active === "workspace-main" ? "PASS" : "FAIL",
        active,
      });
    } else
      findings.push({
        control: "Keyboard skip to main content",
        status: "FAIL",
        firstFocus: focus.label || null,
      });
  } else
    findings.push({
      control: "Keyboard skip to main content",
      status: "FAIL",
      reason: "Skip link not found",
    });
  // Test only disclosure toggles, not settings, account, trading, alert, or auth buttons.
  setPhase("interaction:disclosure");
  for (const label of ["More", ...(safeDisclosures[path] ?? [])]) {
    const summaries = page.locator("summary:visible");
    const matches = matchingSummaryIndices(await summaries.allTextContents(), label);
    if (matches.length !== 1) {
      findings.push({ control: label, status: "NOT_AVAILABLE", matches: matches.length });
      continue;
    }
    const locator = summaries.nth(matches[0]);
    const initial = await locator.evaluate((element) => Boolean(element.parentElement?.open));
    await locator.click({ timeout: 2500 });
    const after = await locator.evaluate((element) => Boolean(element.parentElement?.open));
    await locator.click({ timeout: 2500 });
    const restored = await locator.evaluate((element) => Boolean(element.parentElement?.open));
    findings.push({
      control: label,
      status: after !== initial && restored === initial ? "PASS" : "FAIL",
      initial,
      after,
      restored,
    });
  }
  // A single canonical, read-only navigation/return journey. It cannot reach an
  // auth, alert, execution or external destination under the route guard.
  if (path === "/") {
    const methodology = page.getByRole("link", { name: "How Horizon works", exact: true });
    if ((await methodology.count()) === 1) {
      const journey = [];
      const stages = [
        {
          stage: "link",
          expected: "/methodology",
          action: () => methodology.click({ timeout: 3000 }),
        },
        {
          stage: "back",
          expected: "/",
          action: () => page.goBack({ waitUntil: "domcontentloaded", timeout: 5000 }),
        },
        {
          stage: "forward",
          expected: "/methodology",
          action: () => page.goForward({ waitUntil: "domcontentloaded", timeout: 5000 }),
        },
      ];
      for (const step of stages) {
        setPhase(`interaction:history-${step.stage}`);
        let passed = false;
        try {
          await step.action();
          await page.waitForURL((url) => matchesJourneyUrl(url.href, base.origin, step.expected), {
            timeout: 5000,
          });
          passed = matchesJourneyUrl(page.url(), base.origin, step.expected);
        } catch {
          /* preserve failed stage and actual path instead of inventing a pass */
        }
        journey.push({
          stage: step.stage,
          expected: step.expected,
          actual: sanitizeUrl(page.url()),
          passed,
        });
        if (!passed) break;
      }
      findings.push({
        control: "Read-only methodology link/back/forward",
        status:
          journey.length === stages.length && journey.every((step) => step.passed)
            ? "PASS"
            : "FAIL",
        journey,
      });
    } else
      findings.push({
        control: "Read-only methodology link/back/forward",
        status: "FAIL",
        matches: await methodology.count(),
      });
  }
  setPhase("interaction:complete");
  return findings;
}
console.log(
  JSON.stringify({
    scope: "LOCAL_CI_ISOLATED",
    type: "audit-start",
    engine,
    browserVersion,
    cases: plan.length,
    networkIsolation: isolationProof,
    requestIsolation:
      "Local GET/HEAD allowed, protected paths and all external origins denied; no settings, auth, trade or alerts interactions",
    note: "Offline signed-out shells. No real device/Safari, production latency, model, alerts, authenticated accessibility or full WCAG certification claim.",
  }),
);
try {
  for (const item of plan) {
    const elapsed = Date.now();
    let context;
    let phase = "setup";
    const blocked = [],
      localFailures = [],
      consoleErrors = [],
      exceptions = [],
      cspEvents = [],
      domEvents = [];
    const localReadIds = new WeakMap();
    let nextReadId = 0;
    const nowMs = () => Math.max(0, Date.now() - elapsed);
    const blockedCounts = {},
      failureCounts = {
        localHttp: 0,
        localFailedRequest: 0,
        localNonCancelledRequest: 0,
        console: 0,
        actionableConsole: 0,
        exception: 0,
        cspEvents: 0,
        domErrors: 0,
        domLifecycleEvents: 0,
      };
    const row = { scope: "LOCAL_CI_ISOLATED", type: "case", ...item, browserVersion, http: null };
    try {
      context = await browser.newContext({
        viewport: { width: item.width, height: item.height },
        deviceScaleFactor: 1,
        ...(engine === "firefox" ? {} : { isMobile: item.isMobile, hasTouch: item.hasTouch }),
        ignoreHTTPSErrors: false,
        serviceWorkers: "block",
      });
      await context.route("**/*", async (route) => {
        const request = route.request();
        const disposition = safeRequestDisposition(base, request.url(), request.method());
        if (disposition === "ALLOW_LOCAL_READ") {
          await route.continue();
          return;
        }
        blockedCounts[disposition] = (blockedCounts[disposition] ?? 0) + 1;
        addLimited(blocked, {
          kind: disposition,
          method: request.method(),
          url: sanitizeUrl(request.url()),
          phase,
          elapsedMs: nowMs(),
        });
        await route.abort("blockedbyclient");
      });
      await context.routeWebSocket("**/*", (socket) => {
        blockedCounts.BLOCK_WEBSOCKET = (blockedCounts.BLOCK_WEBSOCKET ?? 0) + 1;
        addLimited(blocked, {
          kind: "BLOCK_WEBSOCKET",
          url: sanitizeUrl(socket.url()),
          phase,
          elapsedMs: nowMs(),
        });
        socket.close({ code: 1008, reason: "isolated browser audit" });
      });
      const page = await context.newPage();
      // Passive diagnostic observer only. No CSP or runtime policy is changed.
      phase = "observer-install";
      await installCspObserver(page, (frameUrl, event) => {
        failureCounts.cspEvents++;
        addLimited(
          cspEvents,
          securityPolicyEvidence(event, {
            origin: base.origin,
            phase,
            elapsedMs: nowMs(),
            frameUrl,
          }),
        );
      });
      await installDomObserver(page, (frameUrl, event) => {
        const observation = formatDomObservation(event, {
          origin: base.origin,
          phase,
          elapsedMs: nowMs(),
          frameUrl,
        });
        if (observation.actionable) failureCounts.domErrors++;
        else failureCounts.domLifecycleEvents++;
        addLimited(domEvents, observation);
      });
      page.on("request", (request) => {
        if (safeRequestDisposition(base, request.url(), request.method()) === "ALLOW_LOCAL_READ") {
          localReadIds.set(request, {
            id: ++nextReadId,
            url: sanitizeUrl(request.url()),
            startPhase: phase,
            startElapsedMs: nowMs(),
            resourceType: request.resourceType(),
          });
        }
      });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        failureCounts.console++;
        const evidence = consoleEvidence({
          message: message.text(),
          location: message.location(),
          phase,
          blocked,
        });
        if (evidence.actionable) failureCounts.actionableConsole++;
        addLimited(consoleErrors, { ...evidence, elapsedMs: nowMs() });
      });
      page.on("pageerror", (error) => {
        failureCounts.exception++;
        addLimited(
          exceptions,
          pageErrorEvidence(error, { origin: base.origin, phase, elapsedMs: nowMs() }),
        );
      });
      page.on("response", (response) => {
        if (
          safeRequestDisposition(base, response.url(), response.request().method()) ===
            "ALLOW_LOCAL_READ" &&
          response.status() >= 400
        ) {
          failureCounts.localHttp++;
          addLimited(localFailures, {
            ...(localReadIds.get(response.request()) ?? {
              url: sanitizeUrl(response.url()),
              id: null,
            }),
            status: response.status(),
            phase,
            elapsedMs: nowMs(),
          });
        }
      });
      page.on("requestfailed", (request) => {
        if (safeRequestDisposition(base, request.url(), request.method()) === "ALLOW_LOCAL_READ") {
          const failure = request.failure()?.errorText ?? "unknown";
          failureCounts.localFailedRequest++;
          const cancelled = /abort|cancel/i.test(failure);
          if (!cancelled) failureCounts.localNonCancelledRequest++;
          addLimited(localFailures, {
            ...(localReadIds.get(request) ?? { url: sanitizeUrl(request.url()), id: null }),
            failure: cancelled ? "aborted or cancelled" : "failed",
            phase,
            elapsedMs: nowMs(),
          });
        }
      });
      phase = "navigation";
      const response = await page.goto(new URL(item.path, base).href, {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      phase = "hydration";
      row.http = response?.status() ?? null;
      Object.assign(row, transportEvidence(base, response?.url(), engine));
      if (engine === "webkit") {
        try {
          const details = await response?.securityDetails();
          row.fixtureSecurityDetails = details
            ? { protocol: details.protocol ?? null, issuer: details.issuer ?? null }
            : null;
        } catch {
          row.fixtureSecurityDetails = null;
        }
      }
      await page.locator("main#workspace-main").waitFor({ state: "visible", timeout: 5000 });
      await page.waitForLoadState("load", { timeout: 5000 });
      await page.waitForTimeout(600); // bounded local hydration observation, not a latency benchmark
      phase = "layout";
      row.layout = await measure(page);
      row.layoutClaimsApplicable = row.layout.appliedLocalBuildStylesheets.length > 0;
      if (!row.layoutClaimsApplicable) {
        row.accessibility = { status: "NOT_RUN_UNSTYLED_FIXTURE", tags: AXE_TAGS };
        row.interactions = [{ status: "NOT_RUN_UNSTYLED_FIXTURE" }];
      } else if (item.extendedChecks) {
        phase = "axe";
        const axe = await withTimeout(
          new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze(),
          15000,
          "Axe timed out",
        );
        row.accessibility = {
          status: "AUTOMATED",
          tags: AXE_TAGS,
          violations: accessibilityRuleRows(axe.violations),
          incomplete: accessibilityRuleRows(axe.incomplete),
          passedRules: axe.passes.length,
        };
        if (!controlProbeDone) {
          controlProbeDone = true;
          const policy = (await response?.allHeaders())?.["content-security-policy"] ?? null;
          phase = "synthetic-control-app-background";
          const control = await syntheticAxeControl(item, policy, consoleErrors);
          console.log(JSON.stringify(control));
          row.syntheticAxeControlStatus = control.attributionStatus ?? control.status;
        }
        phase = "interaction";
        row.interactions = await safeInteractions(page, item.path, (nextPhase) => {
          phase = nextPhase;
        });
      } else {
        row.accessibility = { status: "NOT_RUN_ON_THIS_VIEWPORT", tags: AXE_TAGS };
        row.interactions = [{ status: "NOT_RUN_ON_THIS_VIEWPORT" }];
      }
      phase = "final-assessment";
      row.failures = [
        ...(row.http !== 200 ||
        !row.navigationMatchesOrigin ||
        new URL(response?.url() ?? base.href).pathname !== item.path
          ? ["NAVIGATION"]
          : []),
        ...(row.layout.innerWidth !== item.width || row.layout.innerHeight !== item.height
          ? ["VIEWPORT_MISMATCH"]
          : []),
        ...(!row.layoutClaimsApplicable ? ["FIXTURE_STYLESHEET_NOT_APPLIED"] : []),
        ...(row.layout.overflowPx > 0 ? ["HORIZONTAL_OVERFLOW"] : []),
        ...(!row.layout.title || !row.layout.heading || row.layout.mainLandmarkCount !== 1
          ? ["SHELL_OR_LANDMARK"]
          : []),
        ...(row.layout.smallStandalone.length ? ["UNDERSIZED_STANDALONE_CONTROLS"] : []),
        ...(row.layout.possiblyUnnamed.length ? ["POSSIBLY_UNNAMED_CONTROLS"] : []),
        ...(row.accessibility.violations?.length ? ["AUTOMATED_ACCESSIBILITY"] : []),
        ...(row.interactions.some((interaction) =>
          ["FAIL", "NOT_AVAILABLE"].includes(interaction.status),
        )
          ? ["SAFE_INTERACTION"]
          : []),
        // Playwright WebKit synthesizes pageerror from inspector JS console errors.
        // It remains a failure, separate from independently observed DOM errors.
        ...(failureCounts.exception ? ["PLAYWRIGHT_PAGE_ERROR_DIAGNOSTIC"] : []),
        ...(failureCounts.domErrors ? ["ACTUAL_DOM_ERROR_OR_UNHANDLED_REJECTION"] : []),
        ...(failureCounts.actionableConsole ? ["CONSOLE_ERROR"] : []),
        // Local app response/transport failures are still shown and flagged even
        // in offline fixtures; intentionally blocked external requests are separate.
        ...(failureCounts.localHttp || failureCounts.localNonCancelledRequest
          ? ["LOCAL_NETWORK_FAILURE"]
          : []),
        ...(Object.entries(blockedCounts).some(
          ([kind, count]) =>
            count &&
            ["BLOCK_NON_READ_METHOD", "BLOCK_PROTECTED_PATH", "BLOCK_INVALID_URL"].includes(kind),
        )
          ? ["BLOCKED_UNEXPECTED_LOCAL_ACTION"]
          : []),
      ];
    } catch (error) {
      row.failures = ["CASE_INCOMPLETE"];
      row.error = {
        phase,
        type: normalize(error.name || "Error"),
        reason:
          error.message === "Axe timed out"
            ? "Axe timed out"
            : "Browser navigation, layout, or interaction did not complete in the bounded run",
      };
    } finally {
      row.durationMs = Date.now() - elapsed;
      Object.assign(row, {
        blockedCounts,
        blockedSample: blocked,
        failureCounts,
        localFailuresSample: localFailures,
        consoleErrorsSample: consoleErrors,
        exceptionsSample: exceptions.map((exception) => ({
          ...exception,
          cancellationCorrelation: correlateCancelledRequests(exception, localFailures),
        })),
        cspEventsSample: cspEvents,
        domEventsSample: domEvents,
      });
      if (row.failures.length)
        failureRows.push({
          path: item.path,
          width: item.width,
          height: item.height,
          failures: row.failures,
        });
      checked++;
      console.log(JSON.stringify(row));
      await context?.close();
    }
  }
} finally {
  await browser.close();
}
console.log(
  JSON.stringify({
    scope: "LOCAL_CI_ISOLATED",
    type: "audit-summary",
    engine,
    browserVersion,
    expectedCases: plan.length,
    checked,
    failedCases: failureRows.length,
    failures: failureRows,
    note: "Declared inline prose exceptions and intentionally blocked network requests are listed in case evidence. Axe incomplete results need manual review; no real-device/WCAG/production assertions.",
  }),
);
if (checked !== plan.length || failureRows.length) process.exitCode = 1;
