import { test, expect, loginAs as login } from "./isolated";
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
async function widthCheck(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect.soft(overflow, where).toBeLessThanOrEqual(1);
}
test("browser login, responsive owner views, language, PDF and accessibility", async ({ page }) => {
  mkdirSync(".local/qa", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().includes("/auth/me"))
      errors.push(new URL(r.url()).pathname + " " + r.status());
  });
  const dash = page.waitForResponse((r) => r.url().includes("/api/v1/dashboard?"), { timeout: 45000 });
  await login(page, "owner");
  expect((await dash).status()).toBe(200);
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator(".metric").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1024, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await widthCheck(page, "dashboard " + width);
    if (width === 1440 || width === 360)
      await page.screenshot({ path: ".local/qa/dashboard-" + width + ".png", fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  console.log(
    "Axe dashboard",
    axe.violations.map((v) => [v.id, v.impact, v.nodes.length, v.nodes[0].target]),
  );
  expect
    .soft(axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id))
    .toEqual([]);
  await page.locator("button.language:visible").first().click();
  await expect(page.locator("html")).toHaveAttribute("lang", /sw/);
  const find = page.getByRole("button", { name: "Tafuta miradi" });
  await find.focus();
  await page.keyboard.press("Enter");
  const search = page.getByRole("dialog", { name: "Tafuta mradi" });
  await expect(search).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(search.getByRole("searchbox")).toBeFocused();
  await page.keyboard.type("no-such-jenga-project");
  await expect(search).toContainText("Hakuna miradi inayolingana");
  await search.getByRole("searchbox").fill("Masaki");
  await expect(search).toContainText("Masaki Residence");
  // Chromium consumes the first Escape to clear the native search field.
  await page.keyboard.press("Escape");
  await expect(search.getByRole("searchbox")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  await page.locator("button.language:visible").first().click();
  for (const view of ["projects", "finance", "inventory", "progress", "settings", "reports"]) {
    await page.goto("/app/" + view);
    await expect(page.locator("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await widthCheck(page, view + " " + width);
    }
  }
  const download = page.waitForEvent("download", { timeout: 20000 });
  await page.getByRole("button", { name: /PDF/i }).first().click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  expect(errors).toEqual([]);
});
test("mobile keyboard sign-in shows busy state and a Kiswahili error", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Badili kwenda Kiswahili" }).press("Enter");
  const email = page.getByLabel("Barua pepe", { exact: true });
  await email.fill("unknown-mobile-check@jenga.test");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Umesahau nenosiri?" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Nenosiri", { exact: true })).toBeFocused();
  await page.keyboard.type("fictional-test-only");
  // Hold the outgoing request so even a fast server exercises the loading state.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/auth/login", async (route) => {
    await gate;
    await route.fallback();
  });
  const response = page.waitForResponse((r) => r.url().endsWith("/auth/login"));
  const button = page.getByRole("button", { name: "Ingia", exact: true });
  try {
    await page.keyboard.press("Enter");
    await expect(button).toBeDisabled();
  } finally {
    release();
  }
  expect((await response).status()).toBe(401);
  await expect(page.locator("form").getByRole("alert")).toContainText("Kagua barua pepe na nenosiri");
  await expect(button).toBeEnabled();
  await widthCheck(page, "mobile sign-in error");
});
test("storekeeper sees no finance pages or spend widget", async ({ page }) => {
  const dash = page.waitForResponse((r) => r.url().includes("/api/v1/dashboard?"));
  await login(page, "store");
  const json = await (await dash).json();
  expect(json.data.projects[0]).not.toHaveProperty("spent");
  await expect(page.locator("nav")).toBeVisible();
  await expect(page.locator("nav")).not.toContainText("Finance");
});
test("platform operator has only platform administration", async ({ page }) => {
  await login(page, "platform");
  await expect(page.getByText("Bahari Construction", { exact: false }).first()).toBeVisible();
  await expect(page.locator("nav")).not.toContainText("Finance");
});
