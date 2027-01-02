import test from "node:test";
import assert from "node:assert/strict";
import { validateIsolation } from "./network_isolation.mjs";

const baseline = () => ({
  outerNamespace: "net:[4026531840]",
  currentNamespace: "net:[4026539999]",
  links: [{ ifname: "lo", link_type: "loopback", flags: ["LOOPBACK", "UP", "LOWER_UP"] }],
  ipv4Routes: [
    { dst: "127.0.0.0/8", dev: "lo", type: "local" },
    { dst: "127.0.0.1", dev: "lo", type: "local" },
  ],
  ipv6Routes: [{ dst: "::1", dev: "lo", type: "local" }],
});
const rejects = (changes) =>
  assert.throws(() => validateIsolation({ ...baseline(), ...changes }), /NETWORK ISOLATION FAILED/);

test("accepts a distinct task namespace and a unique active loopback using netlink evidence", () => {
  const actual = validateIsolation(baseline());
  assert.deepEqual(actual.interfaces, ["lo"]);
  assert.equal(actual.namespaceDistinct, true);
  assert.equal(actual.defaultRoutes, 0);
  assert.equal(actual.nonLoopbackRoutes, 0);
  assert.equal(actual.ipv4RouteCount, 2);
  assert.equal(actual.ipv6RouteCount, 1);
});
test("fails closed for same, missing or malformed namespace identity", () => {
  rejects({ currentNamespace: baseline().outerNamespace });
  rejects({ outerNamespace: "" });
  rejects({ currentNamespace: "not-a-namespace" });
  rejects({ outerNamespace: undefined });
});
test("fails for extra links, inactive/misnamed loopback, and malformed link tables", () => {
  rejects({ links: [...baseline().links, { ifname: "eth0", link_type: "ether", flags: ["UP"] }] });
  rejects({ links: [{ ifname: "lo", link_type: "loopback", flags: ["LOOPBACK"] }] });
  rejects({ links: [{ ifname: "lo", link_type: "ether", flags: ["UP", "LOOPBACK"] }] });
  rejects({ links: [{ ifname: "veth", link_type: "loopback", flags: ["UP", "LOOPBACK"] }] });
  rejects({ links: [] });
  rejects({ links: null });
});
test("fails even for default, direct, gateway, indirect and malformed routes", () => {
  for (const route of [
    { dst: "default", dev: "lo" },
    { dst: "0.0.0.0/0", dev: "lo" },
    { dst: "::/0", dev: "lo" },
    { dst: "10.0.0.0/24", dev: "eth0" },
    { dst: "10.0.0.0/24", dev: "lo", gateway: "10.0.0.1" },
    { dst: "10.0.0.0/24", dev: "lo", nexthops: [{ dev: "eth0" }] },
    { dst: "10.0.0.0/24", nhid: 1, dev: "lo" },
    { dst: "10.0.0.0/24", dev: "lo", via: { family: "inet", host: "10.0.0.1" } },
    { dst: "10.0.0.0/24" },
    { dev: "lo" },
    null,
  ]) {
    rejects({ ipv4Routes: [route] });
    rejects({ ipv6Routes: [route] });
  }
  rejects({ ipv4Routes: null });
  rejects({ ipv6Routes: {} });
});
test("a non-default kernel blackhole/prohibit route does not provide an external path", () => {
  const actual = validateIsolation({
    ...baseline(),
    ipv6Routes: [{ dst: "2001:db8::/32", type: "unreachable" }],
  });
  assert.equal(actual.nonLoopbackRoutes, 0);
});
