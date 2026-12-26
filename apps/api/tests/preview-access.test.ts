import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import request from "supertest";
import express from "express";
import { generateKeyPair, SignJWT } from "jose";
import { accessGuard, accessEmail, accessRateKey, previewUserFilter } from "../src/previewAccess.ts";

test("Direct customers require opt-in, Worker secret and trusted IP, never platform sessions", async () => {
  const secret = randomBytes(32).toString("hex");
  const config = { issuer: "https://example.cloudflareaccess.com", audience: "a".repeat(64), secret };
  const app = express();
  app.use("/closed", accessGuard(config));
  app.use(accessGuard({ ...config, directCustomers: true }));
  app.get("/customer", (req, res) => {
    res.json({ filter: previewUserFilter(req), rate: accessRateKey(req), ip: req.get("X-JengaPro-Client-IP") });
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
  const r = await call(token).expect(200);
  assert.deepEqual(r.body, { email: "demo@example.test", leaked: false });
  assert.throws(() => accessGuard({ issuer: "https://wrong.invalid", audience, secret }));
});
