import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp } from "../dist/clientIp.js";

test("uses the CloudFront viewer address and drops the port", () => {
  assert.equal(clientIp({ "cloudfront-viewer-address": "198.51.100.10:46532" }), "198.51.100.10");
});

test("the viewer address wins over a forged X-Forwarded-For", () => {
  const headers = {
    "cloudfront-viewer-address": "198.51.100.10:46532",
    "x-forwarded-for": "203.0.113.9, 198.51.100.10",
  };
  assert.equal(clientIp(headers, "10.0.0.1"), "198.51.100.10");
});

test("falls back to the first X-Forwarded-For entry", () => {
  assert.equal(clientIp({ "x-forwarded-for": "203.0.113.9, 198.51.100.10" }, "10.0.0.1"), "203.0.113.9");
});

test("ignores an unparseable viewer address", () => {
  const headers = { "cloudfront-viewer-address": "not-an-ip:1", "x-forwarded-for": "203.0.113.9" };
  assert.equal(clientIp(headers), "203.0.113.9");
});

test("falls back to the socket address, then to unknown", () => {
  assert.equal(clientIp({}, "::ffff:192.0.2.7"), "192.0.2.7");
  assert.equal(clientIp({}), "unknown");
});

test("IPv6 viewers are keyed by their /64 so one subscriber cannot rotate addresses", () => {
  const a = clientIp({ "cloudfront-viewer-address": "2001:db8:1:2:aaaa:bbbb:cccc:dddd:5000" });
  const b = clientIp({ "cloudfront-viewer-address": "[2001:db8:1:2::9]:6000" });
  const c = clientIp({ "x-forwarded-for": "2001:DB8:1:2:0:0:0:1" });
  assert.equal(a, "2001:db8:1:2::/64");
  assert.equal(b, a);
  assert.equal(c, a);
  assert.notEqual(clientIp({ "cloudfront-viewer-address": "2001:db8:1:3::1:5000" }), a);
});

test("compressed IPv6 addresses are expanded before taking the prefix", () => {
  assert.equal(clientIp({ "x-forwarded-for": "2001:db8::1" }), "2001:db8:0:0::/64");
  assert.equal(clientIp({ "x-forwarded-for": "::1" }), "0:0:0:0::/64");
});
