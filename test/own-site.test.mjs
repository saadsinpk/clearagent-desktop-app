// node --test test/own-site.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { makeOwnSite } = createRequire(import.meta.url)("../src/own-site.js");

test("brand host and its org subdomains are our own site", () => {
  const own = makeOwnSite("https://clearagent.io/login");
  assert.equal(own("https://clearagent.io/home"), true);
  assert.equal(own("https://sadiq.clearagent.io/home"), true);
  assert.equal(own("https://a.b.clearagent.io/"), true);
});

test("look-alikes, other schemes and other sites are not", () => {
  const own = makeOwnSite("https://clearagent.io/login");
  assert.equal(own("https://evilclearagent.io/"), false);
  assert.equal(own("https://clearagent.io.evil.com/"), false);
  assert.equal(own("http://clearagent.io/"), false);
  assert.equal(own("https://clearagent.io:8443/"), false);
  assert.equal(own("https://example.com/"), false);
  assert.equal(own("file:///etc/passwd"), false);
  assert.equal(own("not a url"), false);
});

test("localhost and IPs match exactly, with the port", () => {
  const own = makeOwnSite("http://localhost:3001/login");
  assert.equal(own("http://localhost:3001/home"), true);
  assert.equal(own("http://localhost:3002/home"), false);
  const ip = makeOwnSite("http://127.0.0.1:3001/");
  assert.equal(ip("http://127.0.0.1:3001/x"), true);
  assert.equal(ip("http://1.127.0.0.1:3001/x"), false);
});
