import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Keep credentials inside the local test and out of Playwright reports.
const local = parseEnv(readFileSync("apps/api/.env", "utf8"));
const email = process.env.SUPER_ADMIN_EMAIL ?? local.SUPER_ADMIN_EMAIL;
const password = process.env.SUPER_ADMIN_PASSWORD ?? local.SUPER_ADMIN_PASSWORD;
const origin = "http://localhost:3000";
let browser;
let step = "local configuration";
try {
  if (!email || !password || local.APP_ORIGIN !== origin) throw Error();
  step = "browser startup";
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  step = "login page";
  await page.goto(origin + "/login");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(password);
  step = "authentication";
  const responseFor = (path) =>
    page.waitForResponse(
      (r) => new URL(r.url()).origin === origin && new URL(r.url()).pathname === "/api/v1" + path,
    );
  const login = responseFor("/auth/login");
  const companies = responseFor("/platform/companies").catch(() => null);
  await page.locator("button[type=submit]").click();
  const result = await login;
  if (result.status() !== 200) throw Error();
  const { data } = await result.json();
  if (data.role !== "PLATFORM_ADMIN" || data.companyId !== null || !data.platform) throw Error();
  step = "platform dashboard";
  await page.waitForURL(origin + "/platform");
  if ((await companies)?.status() !== 200) throw Error();
  await page.getByRole("button", { name: "New company" }).waitFor();
  console.log("PASS login, PLATFORM_ADMIN and /platform with authorized company list");
  step = "session refresh";
  const profile = responseFor("/auth/me");
  await page.reload();
  const me = await profile;
  if (!me.ok() || (await me.json()).data.user.id !== data.user.id) throw Error();
  await page.getByRole("button", { name: "Account menu" }).click();
  step = "logout";
  const logout = responseFor("/auth/logout");
  await page.getByRole("button", { name: "Sign out" }).click();
  if (!(await logout).ok()) throw Error();
  await page.waitForURL(origin + "/login");
  const expired = await page.request.get(origin + "/api/v1/auth/me");
  if (expired.status() !== 401) throw Error();
  console.log("PASS session after reload, logout and 401 after logout");
} catch {
  console.error("Super Admin check failed at " + step + ". Check local services and admin settings.");
  process.exitCode = 1;
} finally {
  await browser?.close();
}
