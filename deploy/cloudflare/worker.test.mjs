import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./worker.mjs";
const origin = "https://jengapro-preview.example.workers.dev";
const env = {
  API_ORIGIN: "https://jengapro-test.onrender.com",
  ORIGIN_SECRET: "a".repeat(48),
  ASSETS: {
    fetch: async (r) => new Response(new URL(r.url).pathname, { headers: { "Content-Type": "text/html" } }),
  },
};
const access = { "cf-access-jwt-assertion": "test-assertion" };
test("Preview refuses unconfigured or spoofed destinations", async () => {
  const req = new Request(origin + "/api/v1/auth/me", { headers: access });
  for (const API_ORIGIN of [
    "",
    "http://example.onrender.com",
    "https://example.onrender.com.evil.invalid",
    "https://evil.invalid@api.onrender.com",
  ]) {
    assert.equal((await handle(req, { ...env, API_ORIGIN })).status, 503);
  }
  assert.equal((await handle(new Request("https://example.org/", { headers: access }), env)).status, 403);
});
test("Deep links serve the application but unknown API prefixes never return HTML", async () => {
  for (const path of ["/login", "/platform", "/app/projects/x", "/invite", "/reset"]) {
    const res = await handle(new Request(origin + path), env);
    assert.equal(await res.text(), "/");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
  }
  assert.equal((await handle(new Request(origin + "/api/admin", { headers: access }), env)).status, 404);
});
test("Customer activation uses Cloudflare IP without Access or client-supplied proxy headers", async () => {
  const req = new Request(origin + "/api/v1/auth/invites/accept", {
    method: "POST",
    headers: { "CF-Connecting-IP": "192.0.2.4", "X-JengaPro-Client-IP": "spoof" },
  });
  const res = await handle(req, env, async (_, { headers }) => {
    assert.equal(headers.get("X-JengaPro-Client-IP"), "192.0.2.4");
    assert.equal(headers.has("cf-access-jwt-assertion"), false);
    assert.equal(headers.get("X-JengaPro-Origin"), env.ORIGIN_SECRET);
    return new Response("ok");
  });
  assert.equal(res.status, 200);
});
test("Admin entry requires Access and only sends the proof to the API for verification", async () => {
  const url = origin + "/admin-login";
  assert.equal((await handle(new Request(url), env)).status, 403);
  const headers = { "cf-access-jwt-assertion": "one.two.three" };
  const entry = await handle(new Request(url, { headers }), env);
  assert.equal(entry.status, 303);
  assert.equal(entry.headers.get("location"), "/login");
  const cookie = entry.headers.get("set-cookie");
  assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/);
  const req = new Request(origin + "/api/v1/auth/logout", {
    method: "POST", headers: { cookie: cookie.split(";")[0] },
  });
  const result = await handle(req, env, async (_, init) => {
    assert.equal(init.headers.get("cf-access-jwt-assertion"), "one.two.three");
    assert.equal(init.headers.has("cookie"), false);
    return new Response("ok");
  });
  assert.match(result.headers.get("set-cookie"), /Max-Age=0/);
});
test("Proxy isolates cookies, overrides spoofed origin secret and preserves session, body, CSRF and status", async () => {
  const cookie = "jp_session=" + "d".repeat(64);
  const req = new Request(origin + "/api/v1/test?q=1", {
    method: "POST",
    headers: {
      ...access,
      origin,
      cookie: "CF_Authorization=hidden; " + cookie,
      "X-JengaPro-Origin": "spoof",
      "X-CSRF-Token": "test",
      "Idempotency-Key": "abc",
      "X-Forwarded-For": "spoof",
    },
    body: "hello",
  });
  const res = await handle(req, env, async (url, options) => {
    assert.equal(url.href, env.API_ORIGIN + "/api/v1/test?q=1");
    assert.equal(options.headers.get("cookie"), cookie);
    assert.equal(options.headers.get("X-JengaPro-Origin"), env.ORIGIN_SECRET);
    assert.equal(options.headers.get("X-CSRF-Token"), "test");
    assert.equal(options.headers.get("origin"), origin);
    assert.equal(options.headers.get("idempotency-key"), "abc");
    assert.equal(options.headers.has("X-Forwarded-For"), false);
    assert.equal(options.redirect, "manual");
    assert.equal(await new Response(options.body).text(), "hello");
    return new Response("ok", { status: 201, headers: { "set-cookie": cookie + "; Secure; HttpOnly" } });
  });
  assert.equal(res.status, 201);
  assert.match(res.headers.get("set-cookie"), /Secure; HttpOnly/);
  assert.match(res.headers.get("cache-control"), /no-store/);
});
