import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { extname, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { handle } from "../deploy/cloudflare/worker.mjs";

// No Cloudflare, Neon or Render accounts are used. Exercise the built assets, Worker
// routing and actual local test API. Access JWT validation has separate signed tests.
const origin = "https://jengapro-preview.example.workers.dev";
const directory = resolve(".local/preview-web/out");
const credentials = JSON.parse(readFileSync(".local/test-demo.json", "utf8"));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".woff2": "font/woff2",
};
const env = {
  ORIGIN_SECRET: randomBytes(32).toString("hex"),
  API_ORIGIN: "https://jengapro-test.onrender.com",
  ASSETS: {
    fetch(req) {
      let path = new URL(req.url).pathname;
      if (path === "/") path = "/index.html";
      const file = resolve(directory, "." + decodeURIComponent(path));
      if (!file.startsWith(directory + sep) || !mime[extname(file)])
        return new Response(null, { status: 404 });
      try {
        return new Response(readFileSync(file), { headers: { "content-type": mime[extname(file)] } });
      } catch {
        return new Response(null, { status: 404 });
      }
    },
  },
};
process.chdir("apps/api");
process.env.NODE_ENV = "test";
process.env.STORAGE_DRIVER = "local";
const { testing, databaseUrl } = await import("../apps/api/src/env.ts");
if (!testing || new URL(databaseUrl()).pathname !== "/jengapro_test") throw Error("Test database required");
const { app } = await import("../apps/api/src/app.ts");
const { db } = await import("../apps/api/src/db.ts");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
let browser,
  stage = "Chrome startup";
const failed = new Set();
try {
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (url.origin !== origin) return route.abort();
    const headers = new Headers(await r.allHeaders());
    headers.set("cf-access-jwt-assertion", "isolated-route-test");
    const req = new Request(r.url(), { method: r.method(), headers, body: r.postDataBuffer() });
    const response = await handle(req, env, (u, options) => {
      options.headers.set("origin", "http://localhost:3000");
      return fetch("http://127.0.0.1:" + server.address().port + u.pathname + u.search, {
        ...options,
        duplex: "half",
      });
    });
    if (response.status >= 400 && url.pathname !== "/api/v1/auth/me") failed.add(response.status);
    const output = Object.fromEntries(response.headers);
    delete output["content-length"];
    delete output["content-encoding"];
    return route.fulfill({
      status: response.status,
      headers: output,
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  stage = "static login";
  await page.goto(origin + "/login");
  const email = "owner@jenga.test";
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(credentials[email]);
  stage = "test login";
  const login = page.waitForResponse((r) => r.url().endsWith("/auth/login"));
  await page.locator("button[type=submit]").click();
  if (!(await login).ok()) throw Error();
  stage = "dashboard";
  await page.waitForURL(origin + "/app/dashboard");
  await page.locator(".metric").first().waitFor();
  stage = "dashboard refresh";
  await page.reload();
  await page.locator(".metric").first().waitFor();
  stage = "deep link";
  await page.goto(origin + "/app/tasks");
  await page.locator('nav [aria-current="page"]').filter({ hasText: "Tasks" }).waitFor();
  stage = "logout";
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(origin + "/login");
  if (failed.size) throw Error();
  console.log(
    "PASS preview export, login, dashboard refresh, Tasks deep link and logout on isolated PostgreSQL.",
  );
} catch (e) {
  console.error("Preview smoke failed at", stage, e.name, "HTTP failures", [...failed]);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  await db.$disconnect();
}
