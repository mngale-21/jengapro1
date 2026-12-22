import { test, expect, loginAs } from "./isolated";
import { randomUUID } from "node:crypto";
test("engineer submits evidence, manager approves and accountant funds and pays once", async ({ page }) => {
  async function finance(role: string) {
    await loginAs(page, role);
    await page.getByRole("button", { name: "Finance", exact: true }).first().click();
  }
  await finance("engineer");
  await page.getByRole("button", { name: "New expense" }).click();
  const form = page.getByRole("dialog");
  const evidence = (name: string) =>
    form.locator("[name=file]").setInputFiles({
      name: name + ".pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n% Synthetic " + name + "\n%%EOF\n"),
    });
  const payee = "Lab " + randomUUID().slice(0, 8);
  await form.locator("[name=payee]").fill(payee);
  await form.locator("[name=description]").fill("Test delivery");
  await form.locator("[name=amount]").fill("25.50");
  await evidence("request");
  const create = page.waitForResponse(
    (r) => r.url().endsWith("/expenses") && r.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Save draft" }).click();
  const response = await create;
  expect(response.status()).toBe(200);
  const draft = (await response.json()).data;
  expect(draft.status).toBe("DRAFT");
  expect(draft.payee).toBe(payee);
  await expect(form).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: payee });
  await row.getByRole("button", { name: "Submit" }).click();
  const submit = page.waitForResponse((r) => r.url().endsWith("/expenses/" + draft.id + "/submit"));
  await form.getByRole("button", { name: "Submit" }).click();
  const result = await submit;
  expect(result.status()).toBe(200);
  expect((await result.json()).data.status).toBe("SUBMITTED");
  await expect(row).toContainText("Submitted");
  await expect(row.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await finance("manager");
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(form).toContainText("After this expense");
  await form.locator("[name=reason]").fill("Delivery verified on site");
  await form.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(row).toContainText("Approved");
  const nextSummary = () =>
    page
      .waitForResponse((r) => r.url().includes("/finance/summary?"))
      .then(async (r) => (await r.json()).data);
  await finance("accountant");
  await expect(row).toContainText("Approved");
  await page.getByRole("button", { name: "Funding", exact: true }).click();
  await page.getByRole("button", { name: "Record funding" }).click();
  await form.locator("[name=source]").fill(payee);
  await form.locator("[name=reference]").fill(randomUUID());
  await form.locator("[name=amount]").fill("25.50");
  await evidence("funding");
  await form.getByRole("button", { name: "Save draft" }).click();
  await row.getByRole("button", { name: "Post", exact: true }).click();
  await form.getByRole("button", { name: "Post", exact: true }).click();
  await expect(row).toContainText("Posted");
  const before = nextSummary();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  const funded = await before;
  await row.getByRole("button", { name: "Post", exact: true }).click();
  await form.locator("[name=reference]").fill(randomUUID());
  await form.locator("[name=method]").fill("Bank transfer");
  await evidence("payment");
  const after = nextSummary();
  await form.getByRole("button", { name: "Post", exact: true }).click();
  await expect(row).toContainText("Posted");
  await expect(row.getByRole("button", { name: "Post", exact: true })).toHaveCount(0);
  const paid = await after;
  const cents = (value: string) => BigInt(value.replace(".", ""));
  expect(cents(funded.cash) - cents(paid.cash)).toBe(2550n);
  expect(cents(paid.spent) - cents(funded.spent)).toBe(2550n);
  expect(cents(funded.committed) - cents(paid.committed)).toBe(2550n);
  expect(paid.available).toBe(funded.available);
});
