import { randomUUID } from "node:crypto";
import { test, expect, loginAs } from "./isolated";

test("engineer requests, manager approves, store receives 100 and issues 40 with evidence", async ({
  page,
}) => {
  test.setTimeout(180000);
  const code = "CM-" + randomUUID().slice(0, 8).toUpperCase();
  const name = "Cement " + code;
  const vendor = "Supply " + code;
  const dialog = page.getByRole("dialog");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => dialog.locator("[name=" + name + "]");
  async function save(title: string) {
    await dialog.getByRole("button", { name: title, exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  const item = page.getByRole("row").filter({ hasText: name });
  const bill = page.getByRole("row").filter({ hasText: vendor });
  const requests = "/app/inventory/requests";
  const evidence = (label: string) =>
    field("file").setInputFiles({
      name: label + ".pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n% Test " + label + "\n%%EOF\n"),
    });
  async function postMovement() {
    await save("Save draft");
    const pending = item.filter({ hasText: "Draft" });
    await pending.getByRole("button", { name: "Post", exact: true }).click();
    await save("Post");
    await expect(pending).toHaveCount(0);
  }

  // A new catalogue item per run gives the store a known starting balance.
  await loginAs(page, "store");
  await page.goto("/app/inventory/materials");
  await button("Add material").click();
  await field("sku").fill(code);
  await field("name").fill(name);
  await field("category").fill("Masonry");
  await field("unit").fill("bag");
  await save("Save");
  await expect(item).toBeVisible();

  await loginAs(page, "engineer");
  await page.goto(requests);
  await button("Request material").click();
  await dialog
    .getByRole("combobox")
    .nth(1)
    .selectOption({ label: code + " · " + name + " (bag)" });
  await field("quantity").fill("40");
  await field("reason").fill("Foundation slab");
  await save("Submit request");
  await expect(item).toContainText("Shortage");
  await expect(item.getByRole("button", { name: "Approve" })).toHaveCount(0);

  await loginAs(page, "manager");
  await page.goto(requests);
  await item.getByRole("button", { name: "Approve" }).click();
  await field("reason").fill("Checked against the baseline");
  await save("Approve");
  await expect(item).toContainText("Approved");
  await expect(item.getByRole("button", { name: "Issue" })).toHaveCount(0);

  await loginAs(page, "store");
  await page.goto(requests);
  await item.getByRole("button", { name: "Request purchase" }).click();
  await save("Request purchase");
  await expect(item).toContainText("Requested");
  const procurement = "/app/procurement";
  await loginAs(page, "procurement");
  await page.goto(procurement);
  await button("Add supplier").click();
  await field("name").fill(vendor);
  await field("contact").fill("vendor@example.test");
  await save("Add supplier");
  await item.getByRole("button", { name: "Add quotation" }).click();
  await field("supplierId").selectOption({ label: vendor });
  await field("reference").fill(code);
  await field("quantity").fill("100");
  await field("unitCost").fill("10");
  await evidence("quotation");
  await save("Add quotation");
  await expect(item).toContainText("Quoted");
  await loginAs(page, "accountant");
  await page.goto(procurement);
  await item.getByRole("button", { name: "Verify budget" }).click();
  await field("reason").fill("Cost checked against budget");
  await save("Verify budget");
  await expect(item).toContainText("Verified");
  await loginAs(page, "owner");
  await page.goto(procurement);
  await item.getByRole("button", { name: "Approve purchase" }).click();
  await field("reason").fill("Cost checked against quote");
  await save("Approve purchase");
  await expect(item).toContainText("Approved");
  await loginAs(page, "procurement");
  await page.goto(procurement);
  await item.getByRole("button", { name: "Create order" }).click();
  await field("reference").fill(code);
  await field("deliveryDate").fill("2028-01-20");
  await save("Create order");
  await expect(item).toContainText("Ordered");

  await loginAs(page, "store");
  await page.goto(requests);
  await item.getByRole("button", { name: "Receive purchase" }).click();
  await expect(field("quantity")).toHaveValue("100");
  await field("reference").fill(code);
  await expect(field("unitCost")).toHaveValue("10");
  await evidence("delivery");
  await postMovement();
  await page.goto(requests);
  await item.getByRole("button", { name: "Issue", exact: true }).click();
  await field("recipient").fill("Team A");
  await field("reason").fill("Materials for the foundation");
  await postMovement();
  await page.goto(requests);
  await expect(item).toContainText("Issued");
  await expect(item).toContainText("60 bag");
  await expect(item.getByRole("button", { name: "Issue", exact: true })).toHaveCount(0);

  await loginAs(page, "accountant");
  await page.goto("/app/finance/expenses");
  await expect(bill.getByRole("link", { name: /Delivery evidence/ })).toBeVisible();
  await expect(bill).toContainText("Approved");
});
