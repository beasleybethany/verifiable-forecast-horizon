// Bounded sterile WebKit reproduction of caught reads canceled by a history
// journey. No production app, provider, account, or external request is involved.
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { verifyNetworkIsolation } from "./network_isolation.mjs";
import { createLocalHttpsFixture } from "./local_https_fixture.mjs";
import { installDomObserver, formatDomObservation } from "./browser_dom_observer.mjs";
import { pageErrorEvidence, consoleEvidence, matchesJourneyUrl } from "./browser_evidence.mjs";
import { safeRequestDisposition, sanitizeUrl } from "./extended_audit_plan.mjs";

const isolation = verifyNetworkIsolation(process.env.HORIZON_OUTER_NETNS);
const key = readFileSync(process.argv[2]);
const cert = readFileSync(process.argv[3]);
const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const browser = await playwright.webkit.launch({ headless: true });
const csp =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'; upgrade-insecure-requests";
const startHtml = `<!doctype html><html lang=en><head><title>Caught fetch history control</title></head><body><main><h1>Start</h1><a href="/next">Next</a></main><script>
(function(){
  const documentId=crypto.randomUUID();
  for(let i=0;i<5;i++){
    fetch('/slow/'+documentId+'/'+i).then(response=>response.text()).then(()=>{
      if(typeof window.__horizonCaughtRead==='function')void window.__horizonCaughtRead({documentId,index:i,outcome:'fulfilled'}).catch(()=>{});
    }).catch(error=>{
      if(typeof window.__horizonCaughtRead==='function')void window.__horizonCaughtRead({documentId,index:i,outcome:'caught-rejection',name:typeof error?.name==='string'?error.name:''}).catch(()=>{});
    });
  }
})();
</script></body></html>`;
const nextHtml =
  '<!doctype html><html lang=en><head><title>Next</title></head><body><main><h1>Next</h1><a href="/">Start</a></main></body></html>';
const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
const close = (server) =>
  server
    ? new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      })
    : Promise.resolve();
async function bounded(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("Control timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function run(mode, viewport) {
  const startedAt = Date.now(),
    now = () => Date.now() - startedAt;
  const serverReads = [],
    caught = [],
    domEvents = [],
    pageErrors = [],
    consoleErrors = [],
    networkFailures = [],
    journey = [];
  let resolveFive;
  const fiveStarted = new Promise((resolve) => {
    resolveFive = resolve;
  });
  let context,
    upstream,
    front,
    phase = "setup";
  const handler = (request, response) => {
    const path = new URL(request.url, "http://127.0.0.1/").pathname;
    if (request.method !== "GET") {
      response.writeHead(405);
      response.end();
      return;
    }
    if (path === "/" || path === "/next") {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": csp,
        "cache-control": "no-store",
      });
      response.end(path === "/" ? startHtml : nextHtml);
      return;
    }
    if (!/^\/slow\/[a-f0-9-]{36}\/[0-4]$/.test(path)) {
      response.writeHead(404);
      response.end();
      return;
    }
    const row = { path, startedMs: now(), aborted: false, completed: false };
    serverReads.push(row);
    if (new Set(serverReads.map((item) => item.path)).size === 5) resolveFive();
    const timer = setTimeout(() => {
      if (!response.destroyed) {
        response.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
        response.end("fixture");
        row.completed = true;
      }
    }, 3000);
    response.on("close", () => {
      clearTimeout(timer);
      row.aborted = !response.writableFinished;
      row.closedMs = now();
    });
  };
  const result = {
    scope: "LOCAL_CI_ISOLATED",
    type: "sterile-webkit-history-caught-fetch-control",
    mode,
    viewport,
    browserVersion: browser.version(),
    isolation,
    gateExemption: false,
  };
  try {
    if (mode === "proxy") {
      upstream = createHttpServer(handler);
      await listen(upstream);
      front = createLocalHttpsFixture({ key, cert, upstreamPort: upstream.address().port });
    } else if (mode === "direct")
      front = createHttpsServer({ key, cert, minVersion: "TLSv1.2" }, handler);
    else throw Error("Unsupported control mode");
    await listen(front);
    const base = new URL(`https://127.0.0.1:${front.address().port}/`);
    context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      isMobile: viewport.width <= 430,
      hasTouch: viewport.width <= 430,
      ignoreHTTPSErrors: false,
      serviceWorkers: "block",
    });
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (safeRequestDisposition(base, req.url(), req.method()) === "ALLOW_LOCAL_READ")
        await route.continue();
      else await route.abort("blockedbyclient");
    });
    await context.routeWebSocket("**/*", (socket) =>
      socket.close({ code: 1008, reason: "sterile control" }),
    );
    const page = await context.newPage();
    await installDomObserver(page, (frameUrl, event) =>
      domEvents.push(
        formatDomObservation(event, { origin: base.origin, phase, elapsedMs: now(), frameUrl }),
      ),
    );
    await page.exposeBinding("__horizonCaughtRead", (_source, event) => {
      if (
        /^[a-f0-9-]{36}$/.test(event?.documentId ?? "") &&
        Number.isInteger(event?.index) &&
        event.index >= 0 &&
        event.index < 5 &&
        ["fulfilled", "caught-rejection"].includes(event.outcome)
      )
        caught.push({
          documentId: event.documentId,
          index: event.index,
          outcome: event.outcome,
          phase,
          elapsedMs: now(),
        });
    });
    page.on("pageerror", (error) =>
      pageErrors.push(pageErrorEvidence(error, { origin: base.origin, phase, elapsedMs: now() })),
    );
    page.on("console", (message) => {
      if (message.type() === "error")
        consoleErrors.push({
          ...consoleEvidence({
            message: message.text(),
            location: message.location(),
            phase,
            blocked: [],
          }),
          elapsedMs: now(),
        });
    });
    page.on("requestfailed", (req) => {
      const url = sanitizeUrl(req.url());
      networkFailures.push({
        url,
        phase,
        elapsedMs: now(),
        failure: /abort|cancel/i.test(req.failure()?.errorText ?? "")
          ? "aborted or cancelled"
          : "failed",
      });
    });
    phase = "start";
    const response = await page.goto(base.href, { waitUntil: "domcontentloaded", timeout: 5000 });
    if (response?.status() !== 200) throw Error("Control start unavailable");
    await bounded(fiveStarted, 4000);
    const stages = [
      {
        name: "link",
        path: "/next",
        action: () =>
          page.getByRole("link", { name: "Next", exact: true }).click({ timeout: 3000 }),
      },
      {
        name: "back",
        path: "/",
        action: () => page.goBack({ waitUntil: "domcontentloaded", timeout: 5000 }),
      },
      {
        name: "forward",
        path: "/next",
        action: () => page.goForward({ waitUntil: "domcontentloaded", timeout: 5000 }),
      },
    ];
    for (const stage of stages) {
      phase = `history-${stage.name}`;
      await stage.action();
      await page.waitForURL((url) => matchesJourneyUrl(url.href, base.origin, stage.path), {
        timeout: 5000,
      });
      journey.push({ stage: stage.name, actual: sanitizeUrl(page.url()), passed: true });
    }
    phase = "settle";
    await page.waitForTimeout(1000);
    const actualDomErrors = domEvents.filter((event) => event.actionable === true).length;
    result.status = "COMPLETE";
    result.actualDomErrors = actualDomErrors;
    const handledPaths = new Set(
      caught
        .filter((read) => read.outcome === "caught-rejection")
        .map((read) => `${base.origin}/slow/${read.documentId}/${read.index}`),
    );
    const matched = pageErrors.flatMap((error, index) =>
      [
        ...new Set(
          [...error.locations, ...error.stackLocations]
            .filter(
              (location) => location.kind === "SAME_ORIGIN" && handledPaths.has(location.value),
            )
            .map((location) => location.value),
        ),
      ].map((path) => ({ pageErrorIndex: index, path })),
    );
    result.caughtPageErrorMatches = matched;
    result.interpretation =
      matched.length > 0 && actualDomErrors === 0
        ? "MATCHED_PLAYWRIGHT_PAGEERROR_FOR_OBSERVED_CAUGHT_REJECTION_WITHOUT_DOM_ERROR"
        : pageErrors.length > 0 && actualDomErrors === 0
          ? "INCONCLUSIVE_PLAYWRIGHT_PAGEERROR_WITH_NO_DOM_ERROR_OR_CAUGHT_PATH_MATCH"
          : "NO_SUCH_CONTROL_REPRODUCTION";
  } catch (error) {
    result.status = "INCOMPLETE";
    result.failedPhase = phase;
    result.failure = pageErrorEvidence(error, {
      origin: "https://127.0.0.1",
      phase,
      elapsedMs: now(),
    });
  } finally {
    await context?.close();
    await close(front);
    await close(upstream);
  }
  return {
    ...result,
    serverReads,
    caught,
    domEvents,
    pageErrors,
    consoleErrors,
    networkFailures,
    journey,
    durationMs: now(),
  };
}
try {
  for (const viewport of [
    { width: 375, height: 667 },
    { width: 1440, height: 900 },
  ])
    for (const mode of ["proxy", "direct"]) {
      const result = await run(mode, viewport);
      console.log(JSON.stringify(result));
      if (result.status !== "COMPLETE") process.exitCode = 1;
    }
} finally {
  await browser.close();
}
