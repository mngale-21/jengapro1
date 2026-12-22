import { randomUUID } from "node:crypto";
import { expect, loginAs, test } from "./isolated";

test("DRAFT site planning, measured budget, independent decisions and activation", async ({ page }) => {
  test.setTimeout(240000);
  await loginAs(page, "owner");
  // All writes use the isolated Express fixture. Preserve previous test assignments
  // so other scenarios can still access their original project after this run.
  const name = "Planning " + randomUUID().slice(0, 8);
  const scope = await page.evaluate(async (name) => {
    const profile = await fetch("/api/v1/auth/me");
    const token = (await profile.json()).data.csrfToken;
    async function request(path: string, method = "GET", body?: object) {
      const result = await fetch("/api/v1" + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
      if (!result.ok) throw Error("Planning setup " + path + " returned " + result.status);
      return (await result.json()).data;
    }
    const project = await request("/projects", "POST", {
      name,
      clientRef: "Training",
      location: "Mwanza",
      plannedStart: "2026-01-01",
      plannedEnd: "2028-12-31",
    });
    const site = await request("/projects/" + project.id + "/sites", "POST", { name: "North" });
    const members = await request("/members");
    let engineer = "";
    for (const member of members) {
      if (!["SITE_ENGINEER", "PROJECT_MANAGER", "ACCOUNTANT"].includes(member.role)) continue;
      const bySite = member.role === "SITE_ENGINEER";
      if (bySite) engineer = member.id;
      await request("/members/" + member.id, "PATCH", {
        expectedVersion: member.version,
        assignments: [...member.assignments, { projectId: project.id, ...(bySite && { siteId: site.id }) }],
      });
    }
    return { id: project.id, engineer };
  }, name);
  const project = "/app/projects/" + scope.id + "/";
  const dialog = page.getByRole("dialog");
  const action = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
  async function save(reason?: string) {
    if (reason) await dialog.locator("[name=reason]").fill(reason);
    await dialog.locator("button[type=submit]").click();
    await expect(dialog).toHaveCount(0);
  }
  await loginAs(page, "engineer");
  await page.goto(project + "proposals");
  await action("Propose work package");
  for (const [key, value] of Object.entries({
    name: "Footings",
    description: "North concrete foundations",
    unit: "m",
    targetQty: "50",
    requirements: "Cement, 100 bags",
    estimatedCost: "50000000",
  })) {
    await dialog.locator("[name=" + key + "]").fill(value);
  }
  await save();
  await expect(page.getByText("Submitted", { exact: true }).first()).toBeVisible();
  await loginAs(page, "manager");
  await page.goto(project + "proposals");
  await action("Accept as work package");
  await dialog.locator("[name=ownerId]").selectOption(scope.engineer);
  await dialog.locator("[name=weight]").fill("100");
  await save();
  await action("Submit baseline for approval");
  await save();
  await action("Budget");
  await action("Propose budget");
  await dialog.getByLabel("Line code").fill("CEMENT");
  await dialog.getByLabel("Category").fill("Cement");
  await dialog.getByLabel("Quantity", { exact: true }).fill("100");
  await dialog.getByLabel("Unit", { exact: true }).fill("bag");
  await dialog.getByLabel("Unit cost (TZS)").fill("500000");
  await expect(dialog.getByLabel("Amount (TZS)")).toHaveValue("50000000.00");
  await save("Measured estimate");
  await action("Submit budget");
  await save();
  await loginAs(page, "accountant");
  await page.goto(project + "budget");
  await action("Review calculations");
  await save("Calculations checked");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await loginAs(page, "owner");
  await page.goto(project + "packages");
  await action("Approve baseline");
  await save("Plan checked");
  await action("Budget");
  await expect(page.getByText(/Calculations checked/)).toBeVisible();
  await action("Approve");
  await save("Rates approved");
  await action("Overview");
  await action("Activate");
  await save();
  await expect(page.getByRole("button", { name: "Put on hold" })).toBeVisible();
  // Retain the synthetic record and leave the seeded project's active selection intact.
  await expect(page.getByRole("button", { name: "Complete project", exact: true })).toHaveCount(0);
  await action("Cancel project");
  await save("End synthetic exercise");
  await action("Archive");
  await save();
  await expect(page.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
});
