import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db, fixture } from "./helpers.ts";
import { D, totals } from "../src/ledger.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Actor = Fixture["owner"];
after(async () => {
  await db.$disconnect();
});

const date = "2026-12-18";
const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
const movements = "/inventory/movements";

async function evidence(f: Fixture, who: Actor, kind: "EXPENSE" | "FUNDING" | "MOVEMENT" | "QUOTE") {
  const fields: Record<string, string> = { projectId: f.projectId, kind };
  if (kind !== "FUNDING") fields.siteId = f.siteId;
  return (await who.upload("/attachments", fields, pdf, "receipt.pdf").expect(200)).body.data.id as string;
}

async function expense(f: Fixture, actor: Actor, amount: string, materialRequestId?: string) {
  const data = {
    projectId: f.projectId,
    siteId: f.siteId,
    budgetLineId: f.lineId,
    payee: "Test supplier",
    description: "Test materials",
    materialRequestId,
    date,
    currency: "TZS",
    amount,
    evidenceId: await evidence(f, actor, "EXPENSE"),
  };
  const draft = (await actor.post("/expenses", data).expect(200)).body.data;
  await actor.post("/expenses/" + draft.id + "/submit", { expectedVersion: 1 }).expect(200);
  return "/expenses/" + draft.id;
}

async function funding(f: Fixture, amount: string) {
  const data = {
    projectId: f.projectId,
    source: "Deposit",
    reference: "REF-01",
    currency: "TZS",
    date,
    amount,
    evidenceId: await evidence(f, f.accountant, "FUNDING"),
  };
  const row = (await f.accountant.post("/funding", data).expect(200)).body.data;
  const path = "/funding/" + row.id;
  await f.accountant.post(path + "/post", { expectedVersion: 1 }).expect(200);
  await f.accountant
    .post("/funding", { ...data, evidenceId: await evidence(f, f.accountant, "FUNDING") })
    .expect(409);
  return path;
}

async function stock(f: Fixture) {
  const materialId = (
    await f.store
      .post("/materials", { name: "Cement", sku: "C1", category: "Masonry", unit: "bag" })
      .expect(200)
  ).body.data.id;
  const supplierId = (
    await f.store
      .post("/suppliers", { name: "Synthetic supplier", contact: "supplier@example.test" })
      .expect(200)
  ).body.data.id;
  const key = { projectId: f.projectId, siteId: f.siteId, materialId, date };
  const draft = (
    await f.store
      .post(movements, {
        ...key,
        kind: "RECEIPT",
        supplierId,
        unitCost: "10.25",
        quantity: "100",
        reference: "DEL-01",
        evidenceId: await evidence(f, f.store, "MOVEMENT"),
      })
      .expect(200)
  ).body.data;
  await f.store.post(movements + "/" + draft.id + "/post", { expectedVersion: 1 }).expect(200);
  assert.equal(await db.financeEvent.count({ where: { companyId: f.companyId } }), 0);
  return key;
}

async function approved(f: Fixture, materialId: string, quantity: string) {
  const row = (
    await f.engineer
      .post("/material-requests", {
        projectId: f.projectId,
        siteId: f.siteId,
        workPackageId: f.packageId,
        quantity,
        materialId,
        reason: "Pouring slab",
      })
      .expect(200)
  ).body.data;
  await f.manager
    .post("/material-requests/" + row.id + "/approve", { expectedVersion: 1, reason: "Checked quantities" })
    .expect(200);
  return row.id as string;
}

test("Decimal finance reconciles budget, outstanding commitments and independently funded cash", () => {
  const usage = new Map([["B", { spent: new D("32000000.89"), committed: new D("5000000.10") }]]);
  assert.deepEqual(totals(new D("80000000.01"), new D("50000000.00"), usage), {
    spent: "32000000.89",
    committed: "5000000.10",
    remaining: "47999999.12",
    available: "42999999.02",
    budget: "80000000.01",
    funding: "50000000.00",
    cash: "17999999.11",
  });
});

test("QA-01/02/03/05: authorize every decision, serialize retries and preserve original events", async () => {
  const f = await fixture();
  const fund = await funding(f, "500000");
  const own = await expense(f, f.owner, "250000");
  const decision = { expectedVersion: 2, reason: "Reviewed evidence" };
  await f.store.post(own + "/approve", decision).expect(403);
  await f.owner.post(own + "/approve", decision).expect(403);
  await f.other.get(own).expect(404);
  await f.manager.post(own + "/approve", decision).expect(200);
  const key = randomUUID();
  const payload = {
    expectedVersion: 3,
    method: "Cash",
    reference: "R-1",
    proofId: await evidence(f, f.accountant, "EXPENSE"),
  };
  const post = () => f.accountant.post(own + "/post", payload, key).expect(200);
  const [a, b] = await Promise.all([post(), post()]);
  assert.deepEqual(a.body.data, b.body.data);
  await f.accountant.post(own + "/post", { ...payload, reference: "CHANGED" }, key).expect(409);
  await f.accountant.post(own + "/post", payload).expect(409);
  const events = { companyId: f.companyId, projectId: f.projectId };
  assert.equal(await db.financeEvent.count({ where: { ...events, kind: "EXPENSE" } }), 1);
  const summary = async () =>
    (await f.owner.get("/finance/summary?projectId=" + f.projectId).expect(200)).body.data;
  assert.equal((await summary()).cash, "250000.00");
  const reverse = { expectedVersion: 4, reason: "Test correction" };
  await f.accountant.post(own + "/reverse", reverse).expect(200);
  await f.accountant.post(own + "/reverse", reverse).expect(409);
  await f.accountant.post(fund + "/reverse", { ...reverse, expectedVersion: 2 }).expect(200);
  assert.equal((await summary()).cash, "0.00");
  assert.equal(await db.financeEvent.count({ where: events }), 4);
});

test("QA-06: two approvals cannot both consume the final allocation and a revision must cover commitments", async () => {
  const f = await fixture();
  const a = await expense(f, f.engineer, "600000");
  const b = await expense(f, f.engineer, "600000");
  const body = { expectedVersion: 2, reason: "Valid request" };
  const results = await Promise.all([a, b].map((p) => f.manager.post(p + "/approve", body)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const approved = results[0].status === 200 ? a : b;
  const pending = approved === a ? b : a;
  await f.accountant
    .post(approved + "/post", {
      expectedVersion: 3,
      reference: "PAY",
      method: "Cash",
      proofId: await evidence(f, f.accountant, "EXPENSE"),
    })
    .expect(409);
  await f.manager.post(pending + "/approve", { ...body, budgetOverride: "Additional supply" }).expect(403);
  const [current] = (await f.owner.get("/projects/" + f.projectId + "/budgets").expect(200)).body.data;
  const proposal = (
    await f.manager
      .post("/projects/" + f.projectId + "/budgets", {
        previousId: current.id,
        reason: "Reduce baseline",
        lines: current.lines.map((line: { code: string; category: string; siteId: string | null }) => ({
          code: line.code,
          category: line.category,
          siteId: line.siteId,
          amount: "500000",
        })),
      })
      .expect(200)
  ).body.data;
  await f.manager.post("/budgets/" + proposal.id + "/submit", { expectedVersion: 1 }).expect(200);
  await f.owner
    .post("/budgets/" + proposal.id + "/approve", { expectedVersion: 2, reason: "Reviewed" })
    .expect(409);
  await f.owner
    .post(pending + "/approve", {
      ...body,
      budgetOverride: "Recorded project overage",
      cashOverride: "Credit approved",
    })
    .expect(200);
  assert.equal(await db.auditLog.count({ where: { companyId: f.companyId, action: "expense.approve" } }), 2);
});

test("QA-04: concurrent issues and cumulative returns respect posted quantities", async () => {
  const f = await fixture();
  const key = await stock(f);
  const issue = {
    ...key,
    kind: "ISSUE",
    workPackageId: f.packageId,
    recipient: "Crew",
    reason: "Pouring slab",
    quantity: "60",
  };
  await f.store.post(movements, issue).expect(400);
  await f.store.post(movements, { ...issue, quantity: "0.0001" }).expect(400);
  const requests = [await approved(f, key.materialId, "60"), await approved(f, key.materialId, "60")];
  await f.other.post(movements, { ...issue, materialRequestId: requests[0] }).expect(404);
  const drafts = await Promise.all(
    requests.map((materialRequestId) => f.store.post(movements, { ...issue, materialRequestId }).expect(200)),
  );
  const post = (id: string) => f.store.post(movements + "/" + id + "/post", { expectedVersion: 1 });
  const posted = await Promise.all(drafts.map((d) => post(d.body.data.id)));
  assert.deepEqual(posted.map((r) => r.status).sort(), [200, 409]);
  const success = posted.find((r) => r.status === 200);
  assert.ok(success);
  assert.equal(await db.materialRequest.count({ where: { companyId: f.companyId, status: "ISSUED" } }), 1);
  assert.equal(await db.materialRequest.count({ where: { companyId: f.companyId, status: "APPROVED" } }), 1);
  const issueId = success.body.data.id;
  const input = { ...key, kind: "RETURN", issueId, reason: "Unused material", quantity: "40" };
  const returns = await Promise.all([1, 2].map(() => f.store.post(movements, input).expect(200)));
  await post(returns[0].body.data.id).expect(200);
  await post(returns[1].body.data.id).expect(409);
  const rows = (await f.store.get("/inventory/balances?projectId=" + f.projectId).expect(200)).body.data;
  assert.equal(rows[0].onHand, "80");
});

test("QA-07: transfer retries preserve in-transit quantity and close with one credit", async () => {
  const f = await fixture();
  const { materialId } = await stock(f);
  const input = {
    projectId: f.projectId,
    sourceSiteId: f.siteId,
    destinationSiteId: f.secondSiteId,
    materialId,
    quantity: "20",
    reason: "Replenishment",
  };
  const transfer = (await f.store.post("/transfers", input).expect(200)).body.data;
  const path = "/transfers/" + transfer.id;
  const balances = async () =>
    (await f.store.get("/inventory/balances?projectId=" + f.projectId).expect(200)).body.data;
  const dispatch = { expectedVersion: 1 };
  const received = { expectedVersion: 2 };
  await f.store.post(path + "/dispatch", dispatch).expect(200);
  await f.store.post(path + "/dispatch", dispatch).expect(409);
  assert.equal((await balances())[0].onHand, "80");
  await f.store.post(path + "/receive", received).expect(200);
  await f.store.post(path + "/receive", received).expect(409);
  assert.deepEqual((await balances()).map((r: { onHand: string }) => r.onHand).sort(), ["20", "80"]);
  assert.equal(await db.movement.count({ where: { companyId: f.companyId, transferId: transfer.id } }), 2);
});

test("a count needs independent approval and a stale count cannot replace newer stock", async () => {
  const f = await fixture();
  const key = await stock(f);
  const count = (
    await f.manager
      .post(movements, {
        ...key,
        kind: "ADJUSTMENT",
        counted: "92.75",
        reason: "Counted on site",
        evidenceId: await evidence(f, f.manager, "MOVEMENT"),
      })
      .expect(200)
  ).body.data;
  const path = movements + "/" + count.id;
  const approval = { expectedVersion: 1, reason: "Verified count" };
  await f.manager.post(path + "/approve", approval).expect(403);
  await f.owner.post(path + "/approve", approval).expect(200);
  const issue = (
    await f.store
      .post(movements, {
        ...key,
        kind: "ISSUE",
        workPackageId: f.packageId,
        recipient: "Crew",
        reason: "Pouring slab",
        quantity: "1",
        materialRequestId: await approved(f, key.materialId, "1"),
      })
      .expect(200)
  ).body.data;
  await f.store.post(movements + "/" + issue.id + "/post", { expectedVersion: 1 }).expect(200);
  await f.store.post(path + "/post", { expectedVersion: 2 }).expect(409);
});

test("INV-03 approved requests bind one expense, one evidenced receipt and one authorized issue", async () => {
  const f = await fixture();
  const { projectId, siteId, packageId: workPackageId } = f;
  const materialId = (
    await f.store
      .post("/materials", { name: "Cement", sku: "C1", category: "Masonry", unit: "bag" })
      .expect(200)
  ).body.data.id;
  const supplierId = (
    await f.store.post("/suppliers", { name: "Supplier", contact: "vendor@example.test" }).expect(200)
  ).body.data.id;
  const location = { projectId, siteId, materialId };
  const request = { ...location, workPackageId, quantity: "40", reason: "Site delivery" };
  await f.store.post("/material-requests", request).expect(403);
  await f.engineer.post("/material-requests", { ...request, projectId: f.otherProjectId }).expect(404);
  const materialRequestId = (await f.engineer.post("/material-requests", request).expect(200)).body.data.id;
  const decide = "/material-requests/" + materialRequestId + "/approve";
  const decision = { expectedVersion: 1, reason: "Approved material specification" };
  const issue = { ...request, materialRequestId, date, kind: "ISSUE", recipient: "Team one" };
  await f.store.post(movements, issue).expect(409);
  await f.engineer.post(decide, decision).expect(403);
  await f.other.post(decide, decision).expect(404);
  await f.manager.post(decide, decision).expect(200);
  await f.manager.post(decide, decision).expect(409);
  await f.manager.post(movements, issue).expect(403);
  await f.store.post(movements, { ...issue, siteId: f.secondSiteId }).expect(404);
  await f.store.post(movements, { ...issue, quantity: "41" }).expect(409);
  const list = async () =>
    (await f.store.get("/material-requests?projectId=" + projectId).expect(200)).body.data[0];
  assert.equal((await list()).shortage, true);
  await funding(f, "10000");
  const start = { materialRequestId, expectedVersion: 2 };
  await f.engineer.post("/procurement", start).expect(403);
  const requestId = (await f.store.post("/procurement", start).expect(200)).body.data.id;
  await f.store.post("/procurement", start).expect(409);
  const purchase = "/procurement/" + requestId;
  const quote = {
    expectedVersion: 1,
    supplierId,
    quantity: "100",
    unitCost: "20",
    reference: "Q1",
    evidenceId: await evidence(f, f.procurement, "QUOTE"),
  };
  await f.accountant.post(purchase + "/quotes", quote).expect(403);
  await f.procurement.post(purchase + "/quotes", { ...quote, quantity: "10" }).expect(409);
  const quoteId = (await f.procurement.post(purchase + "/quotes", quote).expect(200)).body.data.id;
  await f.owner.get("/attachments/" + quote.evidenceId + "/download").expect(200);
  await f.store.get("/attachments/" + quote.evidenceId + "/download").expect(403);
  const verify = { ...decision, expectedVersion: 2, quoteId, budgetLineId: f.lineId };
  await f.manager.post(purchase + "/verify", verify).expect(403);
  await f.accountant.post(purchase + "/verify", verify).expect(200);
  const approval = { ...decision, expectedVersion: 3 };
  await f.accountant.post(purchase + "/approve", approval).expect(403);
  const path =
    "/expenses/" + (await f.owner.post(purchase + "/approve", approval).expect(200)).body.data.expenseId;
  await f.owner.post(purchase + "/approve", approval).expect(409);
  const receipt = {
    ...location,
    materialRequestId,
    date,
    kind: "RECEIPT",
    supplierId,
    quantity: "100",
    unitCost: "20",
    reference: "IN-1",
    evidenceId: await evidence(f, f.store, "MOVEMENT"),
  };
  await f.store.post(movements, receipt).expect(409);
  await f.store.post(movements, issue).expect(409);
  await f.engineer
    .post("/expenses", {
      projectId,
      siteId,
      budgetLineId: f.lineId,
      materialRequestId,
      amount: "2000",
      currency: "TZS",
      date,
      payee: "Other supplier",
      description: "Duplicate purchase",
      evidenceId: await evidence(f, f.engineer, "EXPENSE"),
    })
    .expect(409);
  const order = { expectedVersion: 4, reference: "PO-1", deliveryDate: date };
  await f.procurement.post(purchase + "/order", order).expect(200);
  await f.procurement.post(purchase + "/order", order).expect(409);
  const pay = {
    expectedVersion: 1,
    reference: "P1",
    method: "Bank",
    proofId: await evidence(f, f.accountant, "EXPENSE"),
  };
  await f.accountant.post(path + "/post", pay).expect(409);
  await f.store.post(movements, { ...receipt, quantity: "50", unitCost: "40" }).expect(409);
  await f.store.post(movements, { ...receipt, unitCost: "19" }).expect(409);
  const post = async (data: object) => {
    const draft = (await f.store.post(movements, data).expect(200)).body.data;
    await f.store.post(movements + "/" + draft.id + "/post", { expectedVersion: 1 }).expect(200);
  };
  await post(receipt);
  assert.equal((await list()).receiptStatus, "POSTED");
  const bill = (await f.accountant.get("/expenses?projectId=" + projectId).expect(200)).body.data[0];
  assert.equal(bill.receipt.evidenceId, receipt.evidenceId);
  await f.accountant.get("/attachments/" + bill.receipt.evidenceId + "/download").expect(200);
  await f.accountant.post(path + "/post", pay).expect(200);
  await f.accountant.post(path + "/post", pay).expect(409);
  const overview = "/procurement?projectId=" + projectId;
  await f.other.get(overview).expect(404);
  assert.equal((await f.procurement.get(overview).expect(200)).body.data.counts.DELIVERED, 1);
  await f.store.post(movements, { ...receipt, reference: "IN-2" }).expect(409);
  await post(issue);
  await f.store.post(movements, issue).expect(409);
  const row = await list();
  assert.equal(row.onHand, "60");
  assert.equal(row.status, "ISSUED");
  assert.equal(row.purchaseStatus, "POSTED");
  assert.equal(await db.financeEvent.count({ where: { companyId: f.companyId, kind: "EXPENSE" } }), 1);
});
