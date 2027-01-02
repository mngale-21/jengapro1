import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import request from "supertest";
import { app } from "../src/app.ts";
import { origin } from "../src/env.ts";
import { db, fixture, client, confirmSubscription } from "./helpers.ts";

after(() => db.$disconnect());
type Person = ReturnType<typeof client>;
const one = { expectedVersion: 1 };
const review = (expectedVersion: number) => ({ expectedVersion, reason: "Checked supporting details" });
const address = () => randomUUID() + "@jenga.test";
async function accept(link: string, name: string, role: string) {
  const token = new URL(link).pathname.split("/").pop();
  const res = await request(app)
    .post("/api/v1/auth/invites/accept")
    .set("Origin", origin)
    .send({ token, name, password: randomBytes(24).toString("hex") })
    .expect(200);
  const { data } = res.body;
  assert.equal(data.role, role);
  const raw = String(res.headers["set-cookie"][0]).split(";")[0].split("=")[1];
  return client(
    { userId: data.user.id, email: data.user.email, membershipId: data.memberships[0].id },
    raw,
    data.csrfToken,
  );
}

test("QA-02 FIN-02 | disabling finance blocks procurement decisions, amounts and payment details", async () => {
  const f = await fixture();
  const { companyId, projectId, siteId, admin, accountant, owner } = f;
  const query = `?projectId=${projectId}`;
  const material = { name: "Cement", sku: "C1", category: "Masonry", unit: "bag" };
  const materialId = (await f.store.post("/materials", material).expect(200)).body.data.id;
  const supplier = { name: "Supplier", contact: "vendor@example.test" };
  const supplierId = (await f.procurement.post("/suppliers", supplier).expect(200)).body.data.id;
  const demand = {
    projectId,
    siteId,
    materialId,
    workPackageId: f.packageId,
    quantity: "10",
    reason: "Masonry",
  };
  const materialRequestId = (await f.engineer.post("/material-requests", demand).expect(200)).body.data.id;
  await f.manager.post(`/material-requests/${materialRequestId}/approve`, review(1)).expect(200);
  const start = { expectedVersion: 2, materialRequestId };
  const id = (await f.store.post("/procurement", start).expect(200)).body.data.id;
  const path = `/procurement/${id}`;
  const evidence = await f.procurement
    .upload("/attachments", { projectId, siteId, kind: "QUOTE" }, Buffer.from("%PDF-1.4\n%%EOF\n"), "bid.pdf")
    .expect(200);
  const bid = {
    ...one,
    supplierId,
    quantity: "10",
    unitCost: "2500",
    reference: "Q1",
    evidenceId: evidence.body.data.id,
  };
  const quoteId = (await f.procurement.post(`${path}/quotes`, bid).expect(200)).body.data.id;
  const verify = { ...review(2), quoteId, budgetLineId: f.lineId };
  const setFinance = (actor: Person, expectedVersion: number, enabled: boolean) =>
    owner
      .patch(`/members/${actor.membershipId}`, {
        expectedVersion,
        disabledActions: enabled ? [] : ["FINANCE"],
      })
      .expect(200);
  const board = async (actor: Person) => (await actor.get(`/procurement${query}`).expect(200)).body.data;
  const state = () =>
    db.procurementRequest.findFirstOrThrow({
      where: { companyId, projectId, id },
      select: { status: true, version: true, expenseId: true },
    });

  await setFinance(accountant, 1, false);
  const denied = await accountant.post(`${path}/verify`, verify).expect(403);
  assert.equal(denied.body.error.code, "PERMISSION_DISABLED");
  assert.deepEqual(await state(), { status: "QUOTED", version: 2, expenseId: null });
  await setFinance(accountant, 2, true);
  await accountant.post(`${path}/verify`, verify).expect(200);
  await setFinance(admin, 1, false);
  for (const action of ["approve", "return"]) {
    const result = await admin.post(`${path}/${action}`, review(3)).expect(403);
    assert.equal(result.body.error.code, "PERMISSION_DISABLED");
  }
  assert.deepEqual(await state(), { status: "VERIFIED", version: 3, expenseId: null });
  assert.equal(await db.expense.count({ where: { companyId, projectId, materialRequestId } }), 0);
  assert.equal(await db.expenseApproval.count({ where: { companyId, projectId } }), 0);
  assert.equal(await db.auditLog.count({ where: { companyId, targetId: id, actorId: admin.userId } }), 0);

  await owner.post(`${path}/approve`, review(3)).expect(200);
  assert.equal((await board(accountant)).requests[0].payment, "APPROVED");
  const officer = await board(f.procurement);
  assert.equal(officer.requests[0].quotes[0].id, quoteId);
  assert.deepEqual(officer.lines, []);
  assert.equal(officer.requests[0].payment, undefined);
  await setFinance(accountant, 3, false);
  for (const actor of [admin, accountant, f.store]) {
    const limited = await board(actor);
    assert.deepEqual(limited.lines, []);
    const row = limited.requests[0];
    assert.equal(row.material.name, "Cement");
    assert.equal(row.status, "APPROVED");
    assert.deepEqual(row.quotes, []);
    for (const key of ["payment", "budgetLineId", "selectedQuoteId", "checkNote", "decisionNote"])
      assert.ok(!(key in row));
    const report = (await actor.get(`/reports/procurement${query}`).expect(200)).body.data;
    assert.equal(report.columns.length, 7);
    assert.equal(report.rows[0].length, 7);
    assert.deepEqual(report.totals, []);
  }
  const file = await admin
    .post(`/reports/procurement/export${query}&format=xlsx&lang=sw`)
    .buffer(true)
    .parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on("data", (chunk) => chunks.push(chunk));
      stream.on("end", () => done(null, Buffer.concat(chunks)));
    })
    .expect(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.body);
  assert.equal(book.worksheets[0].columnCount, 7);
  assert.equal(book.worksheets[0].lastRow?.getCell(7).value, "APPROVED");
  await setFinance(admin, 2, true);
  assert.equal((await board(admin)).requests[0].budgetLineId, f.lineId);
  assert.equal(await db.expense.count({ where: { companyId, projectId, materialRequestId } }), 1);
  const restored = (await admin.get(`/reports/procurement${query}`).expect(200)).body.data;
  assert.equal(restored.totals[7], "25000.00");
  await f.other.post(`/reports/procurement/export${query}&format=pdf`).expect(404);
});

test("Connected pilot | registration, DRAFT planning, authorized cash and material posting, approved progress and reports", async () => {
  const { platform, other } = await fixture();
  const slug = "pilot-" + randomUUID();
  const registration = (
    await platform
      .post("/platform/companies", {
        name: "Pilot Construction",
        slug,
        email: address(),
        memberLimit: 7,
        projectLimit: 1,
      })
      .expect(200)
  ).body.data;
  const companyId = registration.companyId;
  const owner = await accept((await confirmSubscription(platform, companyId)).inviteUrl, "Owner", "OWNER");
  const project = {
    name: "New school",
    location: "Mwanza",
    clientRef: "Lab",
    plannedStart: "2026-01-01",
    plannedEnd: "2027-12-31",
  };
  const row = (await owner.post("/projects", project).expect(200)).body.data;
  assert.equal(row.status, "DRAFT");
  const projectId = row.id;
  const base = "/projects/" + projectId;
  const q = "?projectId=" + projectId;
  await owner.post("/projects", project).expect(409);
  await other.get(base).expect(404);
  await platform.get(base).expect(403);
  await owner.get("/platform/overview").expect(403);
  const siteId = (await owner.post(base + "/sites", { name: "Main site" }).expect(200)).body.data.id;
  const loc = { projectId, siteId };
  async function employee(role: string, site = true) {
    const url = (await owner.post("/invites", { role, email: address() }).expect(200)).body.data.inviteUrl;
    const person = await accept(url, role, role);
    await person.get(base).expect(404);
    await owner
      .patch("/members/" + person.membershipId, { ...one, assignments: [site ? loc : { projectId }] })
      .expect(200);
    assert.equal((await person.get(base).expect(200)).body.data.status, "DRAFT");
    return person;
  }
  const manager = await employee("PROJECT_MANAGER", false);
  const engineer = await employee("SITE_ENGINEER");
  const accounts = await employee("ACCOUNTANT", false);
  const officer = await employee("PROCUREMENT_OFFICER", false);
  const store = await employee("STOREKEEPER");
  const supervisor = await employee("SUPERVISOR");
  await owner.post("/invites", { role: "SUPERVISOR", email: address() }).expect(409);
  async function dashboard(person: Person) {
    return (await person.get("/dashboard" + q).expect(200)).body.data;
  }
  async function queued(person: Person, kind: string, id: string) {
    const { pending } = await dashboard(person);
    assert.ok(
      pending.some((item: { kind: string; id: string }) => item.kind === kind && item.id === id),
      "Missing queue item " + kind,
    );
  }
  const proposal = (
    await engineer
      .post(base + "/proposals", {
        siteId,
        name: "Foundation",
        description: "Pour concrete",
        unit: "m",
        targetQty: "100",
        requirements: "Cement and formwork",
        estimatedCost: "2000000",
      })
      .expect(200)
  ).body.data;
  await queued(manager, "proposal", proposal.id);
  const workPackageId = (
    await manager
      .post(base + "/work-packages", {
        siteId,
        proposalId: proposal.id,
        description: "Pour concrete",
        name: "Foundation",
        unit: "m",
        targetQty: "100",
        weight: "20",
        ownerId: engineer.membershipId,
        dueDate: "2027-03-01",
      })
      .expect(200)
  ).body.data.id;
  await manager.post(base + "/baseline/submit", one).expect(409);
  await manager
    .post(base + "/work-packages", {
      siteId,
      description: "Remaining construction",
      unit: "m",
      targetQty: "350",
      weight: "80",
      dueDate: "2027-12-01",
    })
    .expect(200);
  await manager.post(base + "/baseline/submit", one).expect(200);
  await queued(owner, "baseline", projectId);
  const draft = (
    await manager
      .post(base + "/budgets", {
        reason: "Initial estimate",
        lines: [
          {
            siteId,
            code: "CEMENT",
            category: "Materials",
            description: "Cement",
            quantity: "100",
            unit: "bag",
            unitCost: "20000",
            amount: "2000000",
          },
          { code: "BUILD", category: "Construction", amount: "48000000" },
        ],
      })
      .expect(200)
  ).body.data;
  const budget = "/budgets/" + draft.id;
  await manager.post(budget + "/submit", one).expect(200);
  await queued(accounts, "checkBudget", draft.id);
  await queued(accounts, "checkBudget", draft.id);
  await accounts.post(budget + "/approve", review(2)).expect(403);
  await accounts.post(budget + "/review", review(2)).expect(200);
  await owner.post(base + "/baseline/approve", review(2)).expect(200);
  await owner.post(budget + "/approve", review(3)).expect(200);
  await owner.patch(base, { expectedVersion: 3, status: "ACTIVE" }).expect(200);
  const date = "2026-12-18";
  async function evidence(person: Person, kind: string) {
    const fields: Record<string, string> = { projectId, kind };
    if (kind !== "FUNDING") fields.siteId = siteId;
    return (
      await person
        .upload("/attachments", fields, Buffer.from("%PDF-1.4\n% Synthetic receipt\n%%EOF\n"), "receipt.pdf")
        .expect(200)
    ).body.data.id;
  }
  const funding = (
    await accounts
      .post("/funding", {
        projectId,
        date,
        source: "Client",
        reference: "PAY-1",
        currency: "TZS",
        amount: "20000000",
        evidenceId: await evidence(accounts, "FUNDING"),
      })
      .expect(200)
  ).body.data;
  await accounts.post("/funding/" + funding.id + "/post", one).expect(200);
  const materialId = (
    await store
      .post("/materials", { sku: "CEM", name: "Cement", unit: "bag", category: "Material" })
      .expect(200)
  ).body.data.id;
  const supplierId = (
    await store.post("/suppliers", { name: "Cement supplier", contact: "synthetic@example.test" }).expect(200)
  ).body.data.id;
  const requested = { ...loc, workPackageId, materialId, quantity: "40", reason: "Foundation works" };
  const materialRequestId = (await engineer.post("/material-requests", requested).expect(200)).body.data.id;
  await queued(manager, "material", materialRequestId);
  await manager.post("/material-requests/" + materialRequestId + "/approve", review(1)).expect(200);
  await queued(store, "issue", materialRequestId);
  const lines = (await engineer.get(base + "/budget-lines").expect(200)).body.data;
  const budgetLineId = lines.find((l: { code: string }) => l.code === "CEMENT").id;
  const request = (await store.post("/procurement", { materialRequestId, expectedVersion: 2 }).expect(200))
    .body.data;
  const purchase = "/procurement/" + request.id;
  await other.get("/procurement" + q).expect(404);
  const bid = {
    expectedVersion: 1,
    supplierId,
    quantity: "100",
    unitCost: "20000",
    reference: "Q-1",
    evidenceId: await evidence(officer, "QUOTE"),
  };
  await engineer.post(purchase + "/quotes", bid).expect(403);
  const quoteId = (await officer.post(purchase + "/quotes", bid).expect(200)).body.data.id;
  await accounts.post(purchase + "/verify", { ...review(2), quoteId, budgetLineId }).expect(200);
  const approvedPurchase = (await owner.post(purchase + "/approve", review(3)).expect(200)).body.data;
  await officer
    .post(purchase + "/order", { expectedVersion: 4, reference: "PO-1", deliveryDate: "2027-01-01" })
    .expect(200);
  const expensePath = "/expenses/" + approvedPurchase.expenseId;
  const payment = {
    expectedVersion: 1,
    method: "Bank",
    reference: "REF-1",
    proofId: await evidence(accounts, "EXPENSE"),
  };
  await accounts.post(expensePath + "/post", payment).expect(409);
  const reserved = (await dashboard(accounts)).projects[0];
  assert.equal(reserved.committed, "2000000.00");
  assert.equal(reserved.cash, "20000000.00");
  const moves = "/inventory/movements";
  const receipt = (
    await store
      .post(moves, {
        ...loc,
        date,
        kind: "RECEIPT",
        materialId,
        supplierId,
        materialRequestId,
        reference: "DEL-1",
        quantity: "100",
        unitCost: "20000",
        evidenceId: await evidence(store, "MOVEMENT"),
      })
      .expect(200)
  ).body.data;
  await store.post(moves + "/" + receipt.id + "/post", one).expect(200);
  const key = randomUUID();
  for (let i = 0; i < 2; i++) await accounts.post(expensePath + "/post", payment, key).expect(200);
  await accounts.post(expensePath + "/post", payment).expect(409);
  const issue = (
    await store
      .post(moves, { ...requested, kind: "ISSUE", date, materialRequestId, recipient: "Crew" })
      .expect(200)
  ).body.data;
  await store.post(moves + "/" + issue.id + "/post", one).expect(200);
  await store.post(moves + "/" + issue.id + "/post", one).expect(409);
  const daily = (
    await supervisor
      .post("/daily-reports", {
        ...loc,
        reportDate: date,
        workDone: "Poured concrete",
        manpower: 6,
        materialsUsed: "40 bags of cement",
        entries: [{ workPackageId, qtyDelta: "50" }],
      })
      .expect(200)
  ).body.data;
  await supervisor.post("/daily-reports/" + daily.id + "/submit", one).expect(200);
  await queued(manager, "report", daily.id);
  assert.equal((await dashboard(owner)).projects[0].progress, "0.00");
  await manager.post("/daily-reports/" + daily.id + "/approve", review(2)).expect(200);
  const final = await dashboard(owner);
  const expected = ["50000000.00", "2000000.00", "48000000.00", "18000000.00", "10.00"];
  const { spent, remaining, cash, progress, budget: approved } = final.projects[0];
  assert.deepEqual([approved, spent, remaining, cash, progress], expected);
  const summary = (await owner.get("/reports/summary" + q).expect(200)).body.data.rows[0];
  assert.deepEqual([summary[2], summary[3], summary[8], summary[6], summary[1]], expected);
  assert.equal(Number((await store.get("/reports/inventory" + q).expect(200)).body.data.rows[0][3]), 60);
  assert.equal(Number((await dashboard(store)).balances[0].onHand), 60);
  assert.equal(await db.financeEvent.count({ where: { companyId, kind: "EXPENSE" } }), 1);
  assert.equal((await owner.get("/reports/work" + q).expect(200)).body.data.totals[6], "10.00");
  assert.equal((await dashboard(accounts)).projects[0].committed, "0.00");
  console.log(
    "Reconciled TZS 50,000,000 approved / 2,000,000 spent / 48,000,000 remaining / 18,000,000 cash / 60 bags / 10% approved work",
  );
});
