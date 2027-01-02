// CI-only local built fixture; no production/account/order interactions.
// Run after the existing localhost app build with dummy configuration.
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const { AxeBuilder } = process.env.HORIZON_AXE_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_AXE_MODULE).href)
  : require("@axe-core/playwright");
const base = new URL(process.env.HORIZON_SMOKE_BASE ?? "http://127.0.0.1:4186");
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || base.username || base.password)
  throw new Error("Loopback built fixture only");
const key = "horizon.education.calibration.v1";
const browser = await playwright.chromium.launch({
  executablePath: process.env.CHROME_BIN ?? "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const dimensions = [
  [390, 844],
  [375, 667],
];
const results = [];
async function geometry(locator) {
  return locator.evaluate((root) => {
    const controls = [
      ...root.querySelectorAll(
        "button:not([disabled]), input:not([disabled]),select:not([disabled]),summary,a[href]",
      ),
    ]
      .filter((node) => {
        const box = node.getBoundingClientRect(),
          style = getComputedStyle(node);
        return (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility !== "hidden" &&
          style.display !== "none"
        );
      })
      .map((node) => {
        const box = node.getBoundingClientRect();
        return {
          tag: node.tagName,
          width: box.width,
          height: box.height,
          left: box.left,
          right: box.right,
        };
      });
    return {
      controls,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      localOverflow: root.scrollWidth - root.clientWidth,
      viewport: innerWidth,
    };
  });
}
function assertGeometry(result) {
  assert(result.controls.length > 0, "No audited controls");
  assert.equal(result.overflow, 0, "Document overflow");
  assert.equal(result.localOverflow, 0, "Component overflow");
  assert(
    result.controls.every(
      (r) => r.width >= 44 && r.height >= 44 && r.left >= -0.5 && r.right <= result.viewport + 0.5,
    ),
    "Undersized or offscreen control",
  );
}
async function accessibility(page, selector) {
  const r = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const report = {
    violations: r.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    incomplete: r.incomplete.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
    passes: r.passes.length,
  };
  return report;
}
try {
  for (const [width, height] of dimensions)
    for (const theme of ["night", "paper"]) {
      const context = await browser.newContext({
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        ignoreHTTPSErrors: false,
        // Education-only fixture must not install the existing notification worker.
        serviceWorkers: "block",
        colorScheme: theme === "paper" ? "light" : "dark",
      });
      const denied = [],
        pageErrors = [];
      let intentionalRpcUnavailable = 0;
      const intentionalSpotSockets = { coinbase: 0, kraken: 0, bitstamp: 0 };
      // Exact existing read-only spot subscriptions from useSpotFeeds.ts.
      // A URL with another host, path, query, credentials, or protocol is unexpected.
      const knownSpotSockets = new Map([
        ["wss://ws-feed.exchange.coinbase.com/", "coinbase"],
        ["wss://ws.kraken.com/v2", "kraken"],
        ["wss://ws.bitstamp.net/", "bitstamp"],
      ]);
      await context.route("**/*", (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin === base.origin && request.method() === "GET") {
          // This education test has no dependency on live research RPCs. Fulfill
          // read-only TanStack calls locally, before the server could access
          // its real public market providers. Plain text + 503 deliberately
          // takes the ordinary failed-response path, not a fabricated result.
          if (/^\/_serverFn\/[a-f0-9]{64}$/.test(url.pathname)) {
            intentionalRpcUnavailable++;
            return route.fulfill({
              status: 503,
              contentType: "text/plain",
              body: "Educational CI fixture: research data unavailable",
              headers: { "Cache-Control": "no-store" },
            });
          }
          if (
            [
              "/desk/paper-trading-ev",
              "/methodology",
              "/favicon.ico",
              "/manifest.webmanifest",
            ].includes(url.pathname) ||
            url.pathname.startsWith("/assets/") ||
            url.pathname.startsWith("/icons/")
          )
            return route.continue();
        }
        const sameOrigin = url.origin === base.origin;
        // Diagnose only same-origin GETs in this local fixture. Do not emit
        // query parameters, fragments, credentials, bodies, or external URLs.
        // Limit both the length and character set; retain the denied gate.
        const pathEvidence =
          sameOrigin && request.method() === "GET" && !url.username && !url.password
            ? {
                pathname: /^\/[a-zA-Z0-9._/-]{0,159}$/.test(url.pathname)
                  ? url.pathname
                  : "<redacted-path>",
                resourceType: request.resourceType().slice(0, 24),
              }
            : {};
        denied.push({
          method: request.method(),
          category: sameOrigin ? "non-read/protected/unexpected-route" : "external",
          ...pathEvidence,
        });
        return route.abort();
      });
      await context.routeWebSocket(/wss?:\/\//, (socket) => {
        // Do not connectToServer(): every fixture WebSocket is closed before
        // reaching a provider. Count only these exact pre-existing spot URLs
        // as intentional offline inputs; anything else fails the denied gate.
        let venue;
        try {
          venue = knownSpotSockets.get(new URL(socket.url()).href);
        } catch {
          /* Unexpected malformed URL. */
        }
        if (venue) intentionalSpotSockets[venue]++;
        else denied.push({ method: "WEBSOCKET", category: "unexpected-websocket" });
        socket.close();
      });
      await context.addInitScript(
        ({ theme }) => {
          localStorage.setItem(
            "desk.experience.v1",
            JSON.stringify({ theme, sound: false, spoken: false, quiet: true }),
          );
        },
        { theme },
      );
      const page = await context.newPage();
      page.on("pageerror", (error) => pageErrors.push(error.name));
      const state = { width, height, theme, scope: "LOCAL_CI", passed: false };
      try {
        let response = await page.goto(new URL("/desk/paper-trading-ev", base).href, {
          waitUntil: "domcontentloaded",
          timeout: 20000,
        });
        assert.equal(response.status(), 200);
        await page
          .locator('.horizon-workspace[data-theme="' + theme + '"]')
          .waitFor({ timeout: 15000 });
        const log = page.getByRole("region", { name: "Simulated outcome & break-even log" });
        const add = log.getByRole("button", { name: "Add hypothetical sample" });
        await add.waitFor({ state: "visible", timeout: 15000 });
        const value = (label) =>
          log
            .getByText(label, { exact: true })
            .locator("xpath=following-sibling::dd")
            .textContent();
        assert.equal(await value("Sample count"), "0");
        const unrelatedBefore = await page.evaluate(
          (key) =>
            Object.fromEntries(
              Object.entries(localStorage).filter(([k]) => k !== key && k !== "desk.experience.v1"),
            ),
          key,
        );
        await add.click();
        assert.equal(await value("Sample count"), "0", "Outcome must be chosen");
        await log.getByRole("combobox", { name: "Hypothetical outcome" }).selectOption("win");
        await add.click();
        assert.equal(await value("Sample count"), "1");
        assert.equal(await value("Quantity-weighted all-in break-even"), "51.75%");
        assert.equal(await value("Quantity-weighted price-implied"), "50.00%");
        await log.getByRole("textbox", { name: "Sample quantity" }).fill("10");
        await log.getByRole("textbox", { name: "Sample entry price ($)" }).fill("0.90");
        await log.getByRole("combobox", { name: "Sample fee scenario" }).selectOption("maker_0pct");
        await log.getByRole("combobox", { name: "Hypothetical outcome" }).selectOption("loss");
        await add.click();
        assert.equal(await value("Sample count"), "2");
        assert.equal(await value("Win rate per sample"), "50.00%");
        assert.equal(await value("Quantity-weighted win rate"), "90.9091%");
        assert.equal(await value("Quantity-weighted price-implied"), "53.6364%");
        assert.equal(await value("Quantity-weighted all-in break-even"), "55.2273%");
        await page.reload({ waitUntil: "domcontentloaded" });
        await add.waitFor({ state: "visible", timeout: 15000 });
        assert.equal(await value("Sample count"), "2", "Reload must restore sample count");
        await log.getByRole("textbox", { name: "Sample entry price ($)" }).fill("1.01");
        await log.getByRole("combobox", { name: "Hypothetical outcome" }).selectOption("win");
        await add.click();
        assert.equal(await value("Sample count"), "2", "Invalid input must not add");
        await log.getByRole("button", { name: "Remove sample 1", exact: true }).click();
        await log.getByRole("button", { name: "Cancel", exact: true }).click();
        assert.equal(await value("Sample count"), "2", "Cancel must preserve");
        await log.getByRole("button", { name: "Remove sample 1", exact: true }).click();
        await log.getByRole("button", { name: "Confirm sample removal" }).click();
        assert.equal(await value("Sample count"), "1");
        state.logGeometry = await geometry(log);
        assertGeometry(state.logGeometry);
        state.logAxe = await accessibility(
          page,
          'section[aria-labelledby="simulated-calibration-heading"]',
        );
        assert.equal(state.logAxe.violations.length, 0, "Log axe violations");
        await log.getByRole("button", { name: "Clear all sample rows" }).click();
        assert.equal(await value("Sample count"), "1", "Clear requires explicit confirmation");
        await log.getByRole("button", { name: "Confirm clear sample log" }).click();
        assert.equal(await value("Sample count"), "0");
        // Corrupt synthetic fixture bytes must not be silently overwritten.
        const broken = '{"version":99,"samples":[]}';
        await page.evaluate(({ key, broken }) => localStorage.setItem(key, broken), {
          key,
          broken,
        });
        await page.reload({ waitUntil: "domcontentloaded" });
        const repair = log.getByRole("button", { name: "Clear unreadable sample log" });
        await repair.waitFor({ state: "visible", timeout: 15000 });
        assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), broken);
        assert.equal(await add.count(), 0);
        await repair.click();
        await log.getByRole("button", { name: "Cancel", exact: true }).click();
        assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), broken);
        await repair.click();
        await log.getByRole("button", { name: "Confirm clear sample log" }).click();
        await add.waitFor({ state: "visible", timeout: 15000 });
        assert.equal(await value("Sample count"), "0");
        const unrelatedAfter = await page.evaluate(
          (key) =>
            Object.fromEntries(
              Object.entries(localStorage).filter(([k]) => k !== key && k !== "desk.experience.v1"),
            ),
          key,
        );
        assert.deepEqual(
          unrelatedAfter,
          unrelatedBefore,
          "Calculator log changed unrelated local storage",
        );
        response = await page.goto(new URL("/methodology", base).href, {
          waitUntil: "domcontentloaded",
          timeout: 20000,
        });
        assert.equal(response.status(), 200);
        const guide = page.getByRole("region", { name: /Bitcoin 15-minute expert playbook/ });
        await guide.waitFor({ state: "visible", timeout: 15000 });
        assert.equal(
          await guide.getByText("Plain-English translation:", { exact: true }).count(),
          8,
        );
        const mechanisms = guide.locator("summary");
        assert.equal(await mechanisms.count(), 8);
        await mechanisms.first().focus();
        await page.keyboard.press("Enter");
        assert.equal(await mechanisms.first().evaluate((n) => n.parentElement.open), true);
        assert.equal(
          await guide.getByRole("link", { name: "CF Benchmarks BRTI" }).getAttribute("href"),
          "https://www.cfbenchmarks.com/data/indices/brti",
        );
        assert.equal(
          await guide
            .getByRole("link", { name: "Kalshi order-book documentation" })
            .getAttribute("href"),
          "https://docs.kalshi.com/getting_started/orderbook_responses",
        );
        assert.equal(
          await guide
            .getByRole("navigation", { name: "Primary playbook references" })
            .getByRole("link")
            .count(),
          8,
        );
        state.guideGeometry = await geometry(guide);
        assertGeometry(state.guideGeometry);
        state.guideAxe = await accessibility(page, "#expert-playbook");
        assert.equal(state.guideAxe.violations.length, 0, "Guide axe violations");
        assert.equal(denied.length, 0, "Blocked non-read/protected/external request");
        assert.equal(pageErrors.length, 0, "Unexpected page error");
        state.passed = true;
      } catch (error) {
        state.error = String(error.message).slice(0, 240);
      } finally {
        state.intentionalRpcUnavailable = {
          category: "LOCAL_RESEARCH_RPC_UNAVAILABLE",
          status: 503,
          count: intentionalRpcUnavailable,
        };
        state.intentionalSpotSocketsUnavailable = {
          category: "LOCAL_EXISTING_SPOT_SOCKETS_CLOSED",
          counts: intentionalSpotSockets,
        };
        state.denied = denied;
        state.pageErrors = pageErrors;
        results.push(state);
        console.log(JSON.stringify(state));
        await context.close();
      }
    }
} finally {
  await browser.close();
}
console.log(
  JSON.stringify({
    scope: "LOCAL_CI",
    checked: results.length,
    passed: results.filter((r) => r.passed).length,
  }),
);
if (results.some((r) => !r.passed)) process.exitCode = 1;
