import { timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { preview } from "./env.ts";

// The public Render URL is never a second login route. Only a request from
// this Worker with an independently verified Cloudflare Access identity can pass.
const identities = new WeakMap<Request, string>();
export function accessEmail(req: Request) {
  return identities.get(req);
}
export function permitsAccount(req: Request, email: string) {
  return !preview || accessEmail(req) === email.toLowerCase();
}
export function platformAllowed(req: Request) {
  return process.env.NODE_ENV !== "production" || (preview && !!accessEmail(req));
}
export function accessGuard(
  config: { issuer: string; audience: string; secret: string },
  key?: JWTVerifyGetKey,
): RequestHandler {
  const { issuer, audience, secret } = config;
  if (
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
    !/^[a-f0-9]{64}$/i.test(audience) ||
    secret.length < 32
  )
    throw Error("Configure Cloudflare Access team origin, application AUD and Worker origin secret.");
  const keys = key ?? createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
  const expected = Buffer.from(secret);
  return async (req, res, next) => {
    const header = Buffer.from(req.get("X-JengaPro-Origin") ?? "");
    const assertion = req.get("Cf-Access-Jwt-Assertion");
    const reject = () => {
      res
        .status(403)
        .json({
          error: {
            code: "ACCESS_REQUIRED",
            message: "Cloudflare Access verification required.",
            fieldErrors: {},
          },
        });
    };
    res.set("Cache-Control", "private, no-store");
    if (!assertion || header.length !== expected.length || !timingSafeEqual(header, expected))
      return reject();
    try {
      const { payload } = await jwtVerify(assertion, keys, {
        issuer,
        audience,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "sub", "email"],
      });
      const email = z.email().parse(payload.email).toLowerCase();
      identities.set(req, email);
    } catch {
      return reject();
    }
    // Never send proxy headers to controllers or trust the visitor's X-Forwarded-For.
    delete req.headers["x-jengapro-origin"];
    delete req.headers["cf-access-jwt-assertion"];
    delete req.headers["x-forwarded-for"];
    next();
  };
}
