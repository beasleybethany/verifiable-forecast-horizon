import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyProxyRequest,
  forwardingHeaders,
  createLocalHttpsFixture,
} from "./local_https_fixture.mjs";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

test("loopback HTTPS can only forward exact same-origin reads; no workers, orders, auth or arbitrary target", () => {
  const origin = new URL("https://127.0.0.1:4443/");
  assert.equal(
    classifyProxyRequest(origin, "/assets/app.css", origin.host, "GET"),
    "ALLOW_LOCAL_READ",
  );
  assert.equal(classifyProxyRequest(origin, "/", origin.host, "HEAD"), "ALLOW_LOCAL_READ");
  assert.equal(
    classifyProxyRequest(origin, "//example.invalid/external", origin.host, "GET"),
    "BLOCK_EXTERNAL_ORIGIN",
  );
  assert.equal(
    classifyProxyRequest(origin, "https://example.invalid", origin.host, "GET"),
    "BLOCK_INVALID_HOST_OR_TARGET",
  );
  assert.equal(
    classifyProxyRequest(origin, "/", "foreign.invalid", "GET"),
    "BLOCK_INVALID_HOST_OR_TARGET",
  );
  assert.equal(
    classifyProxyRequest(origin, "/api/worker", origin.host, "GET"),
    "BLOCK_PROTECTED_PATH",
  );
  assert.equal(
    classifyProxyRequest(origin, "/api/alerts/test", origin.host, "POST"),
    "BLOCK_NON_READ_METHOD",
  );
});
test("fixture forwards exact existing security policy, excludes only HTTP hop headers", () => {
  const csp = "default-src 'self'; script-src 'self'; upgrade-insecure-requests";
  const actual = forwardingHeaders({
    connection: "keep-alive, x-transient",
    "x-transient": "x",
    "transfer-encoding": "chunked",
    "content-security-policy": csp,
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "cache-control": "no-store",
    "content-type": "text/html",
  });
  assert.equal(actual["content-security-policy"], csp);
  assert.equal(actual["strict-transport-security"], "max-age=31536000; includeSubDomains");
  assert.equal(actual["cache-control"], "no-store");
  assert.ok(!Object.hasOwn(actual, "connection"));
  assert.ok(!Object.hasOwn(actual, "x-transient"));
  assert.ok(!Object.hasOwn(actual, "transfer-encoding"));
});

test("actual loopback TLS requires fixture CA and preserves CSP/HSTS; protected/write requests never reach upstream", async () => {
  const directory = mkdtempSync(join(tmpdir(), "horizon-fixture-tls-test-"));
  const csp = "default-src 'self'; upgrade-insecure-requests";
  let proxy,
    upstream,
    upstreamRequests = 0;
  const listen = (server) =>
    new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  const request = (url, options) =>
    new Promise((resolve, reject) => {
      const req = httpsRequest(url, options, (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            body,
            csp: res.headers["content-security-policy"],
            hsts: res.headers["strict-transport-security"],
          }),
        );
      });
      req.on("error", reject);
      req.end();
    });
  try {
    execFileSync(
      "bash",
      [join(dirname(fileURLToPath(import.meta.url)), "create_fixture_ca.sh"), directory],
      { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 },
    );
    assert.equal(existsSync(join(directory, "root.key")), false);
    const ca = readFileSync(join(directory, "root.crt"));
    upstream = createServer((req, res) => {
      upstreamRequests++;
      assert.equal(req.headers["x-forwarded-proto"], "https");
      res.writeHead(200, {
        "content-security-policy": csp,
        "strict-transport-security": "max-age=31536000",
      });
      res.end("fixture");
    });
    await listen(upstream);
    proxy = createLocalHttpsFixture({
      key: readFileSync(join(directory, "leaf.key")),
      cert: readFileSync(join(directory, "leaf.crt")),
      upstreamPort: upstream.address().port,
    });
    await listen(proxy);
    const origin = `https://127.0.0.1:${proxy.address().port}`;
    const trusted = await request(origin, { ca });
    assert.deepEqual(trusted, { status: 200, body: "fixture", csp, hsts: "max-age=31536000" });
    assert.equal(upstreamRequests, 1);
    await assert.rejects(request(origin, {}));
    assert.equal((await request(`${origin}/api/worker`, { ca })).status, 403);
    assert.equal((await request(origin, { ca, method: "POST" })).status, 403);
    assert.equal(upstreamRequests, 1);
  } finally {
    for (const server of [proxy, upstream])
      if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});
