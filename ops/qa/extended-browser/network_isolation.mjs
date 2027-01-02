// Authoritative isolation proof: the task's own /proc namespace identity and
// netlink queries. Mounted /sys/class/net can reflect a different namespace.
import { execFileSync } from "node:child_process";
import { readlinkSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NETNS_ID = /^net:\[\d+\]$/;
const BLOCKED_ROUTE_TYPES = new Set(["blackhole", "unreachable", "prohibit", "throw"]);
const DEFAULT_DESTINATIONS = new Set(["default", "0.0.0.0/0", "::/0"]);
function deny(reason) {
  throw Error(`NETWORK ISOLATION FAILED: ${reason}`);
}

export function validateIsolation({
  outerNamespace,
  currentNamespace,
  links,
  ipv4Routes,
  ipv6Routes,
}) {
  if (!NETNS_ID.test(outerNamespace ?? "") || !NETNS_ID.test(currentNamespace ?? ""))
    deny("namespace identity unavailable or malformed");
  if (outerNamespace === currentNamespace) deny("task network namespace matches outer runner");
  if (!Array.isArray(links) || links.length !== 1)
    deny("netlink does not report exactly one interface");
  const loopback = links[0];
  if (
    loopback?.ifname !== "lo" ||
    loopback?.link_type !== "loopback" ||
    !Array.isArray(loopback.flags) ||
    !loopback.flags.includes("LOOPBACK") ||
    !loopback.flags.includes("UP")
  )
    deny("netlink loopback interface not uniquely active");
  for (const routes of [ipv4Routes, ipv6Routes]) {
    if (!Array.isArray(routes)) deny("netlink route table unavailable or malformed");
    for (const route of routes) {
      if (!route || typeof route !== "object" || typeof route.dst !== "string" || !route.dst)
        deny("netlink route missing a destination");
      if (DEFAULT_DESTINATIONS.has(route.dst)) deny("default route exists");
      if (
        route.gateway !== undefined ||
        route.via !== undefined ||
        route.nexthops !== undefined ||
        route.nhid !== undefined
      )
        deny("gateway or indirect route exists");
      if (route.dev !== "lo" && !(route.dev === undefined && BLOCKED_ROUTE_TYPES.has(route.type)))
        deny("non-loopback route exists");
    }
  }
  return {
    outerNamespace,
    currentNamespace,
    namespaceDistinct: true,
    interfaces: ["lo"],
    loopbackActive: true,
    ipv4RouteCount: ipv4Routes.length,
    ipv6RouteCount: ipv6Routes.length,
    defaultRoutes: 0,
    nonLoopbackRoutes: 0,
    source: "proc self network namespace identity + iproute2 JSON netlink link/route tables",
  };
}

export function verifyNetworkIsolation(outerNamespace) {
  if (process.platform !== "linux") deny("Linux network namespace required");
  let currentNamespace, links, ipv4Routes, ipv6Routes;
  try {
    currentNamespace = readlinkSync("/proc/self/ns/net");
    const query = (args) =>
      JSON.parse(
        execFileSync("ip", args, {
          encoding: "utf8",
          timeout: 3000,
          maxBuffer: 256 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
        }),
      );
    links = query(["-json", "link", "show"]);
    ipv4Routes = query(["-json", "-4", "route", "show", "table", "all"]);
    ipv6Routes = query(["-json", "-6", "route", "show", "table", "all"]);
  } catch {
    deny("could not read current namespace identity and netlink tables");
  }
  return validateIsolation({ outerNamespace, currentNamespace, links, ipv4Routes, ipv6Routes });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(verifyNetworkIsolation(process.argv[2])));
}
