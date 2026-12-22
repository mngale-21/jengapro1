import { randomUUID } from "node:crypto";
import { test, expect, loginAs } from "./isolated";

test("Company registration waits for external payment and opens a receipt once", async ({ page }) => {
  await loginAs(page, "platform");
  const key = randomUUID();
  await page.getByRole("button", { name: "New company" }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator('[name="name"]').fill("Pilot " + key.slice(0, 6));
  await dialog.locator('[name="slug"]').fill("pilot-" + key);
  await dialog.locator('[name="email"]').fill(key + "@jenga.test");
  await dialog.locator("button[type=submit]").click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await page.locator('[name="amount"]').fill("35000");
  await page.locator('[name="reference"]').fill(key);
  await page.getByRole("button", { name: "Save pending payment" }).click();
  await page.getByRole("button", { name: "Confirm payment" }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Receipt PDF")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Receipt PDF")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm payment" })).toHaveCount(0);
  await loginAs(page, "owner");
  await page.getByRole("button", { name: "Subscription" }).click();
  await expect(page.getByText("Payment history", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  // Let the owner's parallel project/site requests finish before releasing the isolated API.
  await page.waitForLoadState("networkidle");
});
