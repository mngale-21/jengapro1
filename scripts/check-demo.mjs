import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { once } from "node:events";
import { serve } from "./serve-demo.mjs";
const server = serve();
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(9000);
  const unexpected = [];
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== "http://127.0.0.1:4173" || u.pathname.startsWith("/api/")) {
      unexpected.push(u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("http://127.0.0.1:4173/");
  await page.getByText("40%", { exact: true }).waitFor();
  const role = page.locator("select").first();
  await role.selectOption("PROJECT_MANAGER");
  await page.getByText("Approve report", { exact: true }).click();
  await page.getByText("42%", { exact: true }).waitFor();
  await page.getByText("Approve request", { exact: true }).click();
  await role.selectOption("STOREKEEPER");
  await page.getByText("Issue bags", { exact: true }).click();
  await page.getByText("45", { exact: true }).waitFor();
  await page.getByText("Reset Demo", { exact: true }).click();
  await page.getByText("60", { exact: true }).waitFor();
  await page.getByText("40%", { exact: true }).waitFor();
  assert.equal(await role.inputValue(), "OWNER");
  assert.deepEqual(unexpected, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log("PASS mobile demo: role changes, report approval, issue, reset, no API calls.");
  if (process.env.PORTFOLIO_DIR) {
    const { check } = await import("./check-journey.mjs");
    await check(browser, process.env.PORTFOLIO_DIR);
  }
} finally {
  await browser?.close();
  server.close();
}
