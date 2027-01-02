import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import request from "supertest";
import express from "express";
import { generateKeyPair, SignJWT } from "jose";
import { accessGuard, accessEmail, accessRateKey, previewUserFilter } from "../src/previewAccess.ts";

test("Private preview requires Access even when a legacy direct-login setting is present", () => {
  // Load the actual preview app in a fresh process, without inheriting credentials or using a database.
  const origin = "https://jengapro-preview.example.workers.dev";
  const appUrl = new URL("../src/app.ts", import.meta.url);
  const script = `
    import request from "supertest";
    import { generateKeyPair, exportJWK, SignJWT } from "jose";
    const { app } = await import("${appUrl.href}");
    const { ORIGIN_SECRET, CF_ACCESS_ISSUER, CF_ACCESS_AUD, APP_ORIGIN } = process.env;
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const key = await exportJWK(publicKey);
    globalThis.fetch = async url => {
      if (String(url) !== CF_ACCESS_ISSUER + "/cdn-cgi/access/certs") throw Error("Unexpected URL");
      return Response.json({ keys: [{ ...key, kid: "local", alg: "RS256" }] });
    };
    const token = await new SignJWT({ email: "owner@jenga.test" })
      .setProtectedHeader({ alg: "RS256", kid: "local" })
      .setSubject("owner").setIssuer(CF_ACCESS_ISSUER).setAudience([CF_ACCESS_AUD])
      .setIssuedAt().setExpirationTime("5m").sign(privateKey);
    const headers = { "X-JengaPro-Origin": ORIGIN_SECRET, "X-JengaPro-Client-IP": "192.0.2.5" };
    const api = request(app);
    await api.get("/healthz").expect(200);
    await api.get("/api/v1/auth/me").set(headers).expect(403);
    await api.post("/api/v1/auth/login").set(headers).set("Origin", APP_ORIGIN).send({}).expect(403);
    const signed = { ...headers, "Cf-Access-Jwt-Assertion": token };
    await api.get("/api/v1/auth/me").set(signed).expect(401);
    await api.post("/api/v1/auth/login").set(signed).set("Origin", APP_ORIGIN)
      .send({email:"other@jenga.test", password:"unrelated-test-input"}).expect(401);
  `;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: new URL("..", import.meta.url),
    windowsHide: true,
    timeout: 60000,
    encoding: "utf8",
    env: {
      SystemRoot: process.env.SystemRoot,
      NODE_ENV: "production",
      JENGAPRO_TARGET: "preview",
      DIRECT_CUSTOMER_LOGIN: "true",
      APP_ORIGIN: origin,
      APP_URL: origin,
      DATABASE_URL: `postgresql://demo:${randomBytes(24).toString("hex")}@ep-example-123.eu-west-1.aws.neon.tech/jengapro_preview?sslmode=verify-full`,
      SESSION_SECRET: randomBytes(32).toString("hex"),
      ORIGIN_SECRET: randomBytes(32).toString("hex"),
      CF_ACCESS_ISSUER: "https://example.cloudflareaccess.com",
      CF_ACCESS_AUD: randomBytes(32).toString("hex"),
    },
  });
  if (run.error) throw run.error;
  const status = run.stderr.match(/expected \d{3} "[^"]+", got \d{3} "[^"]+"/)?.[0];
  assert.equal(run.status, 0, status ?? "Isolated preview access check failed");
});

test("Public production accepts guests only through the configured Worker and enforces Origin", () => {
  const origin = "https://jengapro-preview.evodi.workers.dev";
  const appUrl = new URL("../src/app.ts", import.meta.url);
  const script = `
    import request from "supertest";
    const { app } = await import("${appUrl.href}");
    const api = request(app);
    const headers = { "X-JengaPro-Origin": process.env.ORIGIN_SECRET, "X-JengaPro-Client-IP": "192.0.2.5" };
    await api.get("/healthz").expect(200);
    await api.get("/api/v1/auth/me").expect(403);
    await api.get("/api/v1/auth/me").set("X-JengaPro-Origin", process.env.ORIGIN_SECRET).expect(403);
    await api.get("/api/v1/auth/me").set(headers).expect(401);
    await api.get("/api/v1/platform/companies").set(headers).expect(401);
    await api.post("/api/v1/auth/login").set(headers).set("Origin","https://other.example").send({}).expect(403);
    await api.post("/api/v1/auth/login").set(headers).set("Origin",process.env.APP_ORIGIN).send({}).expect(400);
  `;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: new URL("..", import.meta.url), windowsHide: true, timeout: 60000, encoding: "utf8",
    env: {
      SystemRoot: process.env.SystemRoot, NODE_ENV: "production", JENGAPRO_TARGET: "public",
      APP_ORIGIN: origin, APP_URL: origin,
      DATABASE_URL: `postgresql://demo:${randomBytes(24).toString("hex")}@ep-example-123.eu-west-1.aws.neon.tech/jengapro_production?sslmode=verify-full`,
      SESSION_SECRET: randomBytes(32).toString("hex"), ORIGIN_SECRET: randomBytes(32).toString("hex"),
      CF_ACCESS_ISSUER: "https://example.cloudflareaccess.com", CF_ACCESS_AUD: randomBytes(32).toString("hex"),
    },
  });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr.match(/expected \d{3} "[^"]+", got \d{3} "[^"]+"/)?.[0] ??
    "Isolated production guard failed");
});

test("The optional customer guard requires explicit opt-in, Worker secret and trusted IP", async () => {
  const secret = randomBytes(32).toString("hex");
  const config = { issuer: "https://example.cloudflareaccess.com", audience: "a".repeat(64), secret };
  const app = express();
  app.use("/closed", accessGuard(config));
  app.use(accessGuard({ ...config, directCustomers: true }));
  app.get("/customer", (req, res) => {
    res.json({
      filter: previewUserFilter(req),
      rate: accessRateKey(req),
      ip: req.get("X-JengaPro-Client-IP"),
    });
  });
  const headers = { "X-JengaPro-Origin": secret, "X-JengaPro-Client-IP": "192.0.2.5" };
  await request(app).get("/closed").set(headers).expect(403);
  await request(app).get("/customer").set("X-JengaPro-Client-IP", "192.0.2.5").expect(403);
  await request(app).get("/customer").set("X-JengaPro-Origin", secret).expect(403);
  await request(app).get("/customer").set(headers).set("Cf-Access-Jwt-Assertion", "bad").expect(403);
  const r = await request(app).get("/customer").set(headers).expect(200);
  assert.deepEqual(r.body, { filter: { platform: false }, rate: "192.0.2.5" });
});

test("Only signed, unexpired Access identities from the configured Worker reach preview routes", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const issuer = "https://example.cloudflareaccess.com";
  const audience = randomBytes(32).toString("hex");
  const secret = randomBytes(32).toString("hex");
  const app = express();
  app.use(accessGuard({ issuer, audience, secret }, async () => publicKey));
  app.get("/private", (req, res) => {
    res.json({
      email: accessEmail(req),
      leaked: !!(req.get("X-JengaPro-Origin") || req.get("Cf-Access-Jwt-Assertion")),
    });
  });
  const sign = (aud = audience, iss = issuer, expiration = "1m") =>
    new SignJWT({ email: "Demo@example.test" })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(iss)
      .setSubject("example")
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(expiration)
      .sign(privateKey);
  const call = (token: string, origin = secret) =>
    request(app).get("/private").set("X-JengaPro-Origin", origin).set("Cf-Access-Jwt-Assertion", token);
  const token = await sign();
  await request(app).get("/private").expect(403);
  await call(token, "incorrect").expect(403);
  await call("malformed").expect(403);
  await call(await sign("different")).expect(403);
  await call(await sign(audience, "https://other.cloudflareaccess.com")).expect(403);
  await call(await sign(audience, issuer, "-1m")).expect(403);
  const other = await generateKeyPair("RS256");
  const forged = await new SignJWT({ email: "demo@example.test" })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject("example")
    .setIssuedAt()
    .setExpirationTime("1m")
    .sign(other.privateKey);
  await call(forged).expect(403);
  const r = await call(token).expect(200);
  assert.deepEqual(r.body, { email: "demo@example.test", leaked: false });
  assert.throws(() => accessGuard({ issuer: "https://wrong.invalid", audience, secret }));
});
