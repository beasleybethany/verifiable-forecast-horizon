// Loopback-only reverse proxy for the WebKit fixture. Preserve application CSP,
// HSTS, status and body. No certificate bypass, no remote destination or writes.
import { createServer as createHttpsServer } from "node:https";
import { request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { safeRequestDisposition } from "./extended_audit_plan.mjs";
import { verifyNetworkIsolation } from "./network_isolation.mjs";

const hopHeaders = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);
export function forwardingHeaders(headers) {
  const nominated = String(headers.connection ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase());
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([key]) => !hopHeaders.has(key.toLowerCase()) && !nominated.includes(key.toLowerCase()),
    ),
  );
}
export function classifyProxyRequest(origin, requestTarget, host, method) {
  if (host !== origin.host || typeof requestTarget !== "string" || !requestTarget.startsWith("/"))
    return "BLOCK_INVALID_HOST_OR_TARGET";
  try {
    return safeRequestDisposition(origin, new URL(requestTarget, origin).href, method);
  } catch {
    return "BLOCK_INVALID_URL";
  }
}
export function createLocalHttpsFixture({ key, cert, upstreamPort }) {
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535)
    throw Error("Invalid local upstream port");
  const server = createHttpsServer({ key, cert, minVersion: "TLSv1.2" }, (request, response) => {
    const address = server.address();
    const origin = new URL(`https://127.0.0.1:${address.port}/`);
    if (
      classifyProxyRequest(origin, request.url, request.headers.host, request.method) !==
      "ALLOW_LOCAL_READ"
    ) {
      response.writeHead(403);
      response.end("Blocked by isolated fixture proxy");
      return;
    }
    const headers = forwardingHeaders(request.headers);
    headers.host = origin.host;
    headers["x-forwarded-host"] = origin.host;
    headers["x-forwarded-proto"] = "https";
    // Ignore any client-supplied forwarded routing headers; no proxy to external destinations.
    delete headers.forwarded;
    delete headers["x-forwarded-for"];
    const upstream = httpRequest(
      {
        hostname: "127.0.0.1",
        port: upstreamPort,
        path: request.url,
        method: request.method,
        headers,
        timeout: 10000,
      },
      (upstreamResponse) => {
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          forwardingHeaders(upstreamResponse.headers),
        );
        upstreamResponse.pipe(response);
      },
    );
    upstream.on("timeout", () => upstream.destroy(Error("Local fixture upstream timeout")));
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end("Local fixture unavailable");
    });
    request.on("aborted", () => upstream.destroy());
    response.on("close", () => {
      if (!response.writableEnded) upstream.destroy();
    });
    upstream.end(); // GET/HEAD only; no request payload forwarded.
  });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyNetworkIsolation(process.env.HORIZON_OUTER_NETNS);
  const key = readFileSync(process.argv[2]);
  const cert = readFileSync(process.argv[3]);
  const server = createLocalHttpsFixture({ key, cert, upstreamPort: 4186 });
  server.listen(4443, "127.0.0.1", () =>
    console.log("Trusted isolated HTTPS fixture listening on 127.0.0.1:4443"),
  );
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => server.close(() => process.exit(0)));
}
