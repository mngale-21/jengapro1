import { after, test } from "node:test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import request from "supertest";
import { app } from "../src/app.ts";
import { db, fixture, confirmSubscription } from "./helpers.ts";
import { databaseUrl, origin } from "../src/env.ts";

after(async () => {
  await db.$disconnect();
});

test("QA-13 test runner refuses to use a non-test database", () => {
  const before = process.env.TEST_DATABASE_URL;
  try {
    process.env.TEST_DATABASE_URL = process.env.DATABASE_URL;
    assert.throws(() => databaseUrl(), /Refusing access/);
    process.env.TEST_DATABASE_URL = "postgresql://example.test/jengapro_test";
    assert.throws(() => databaseUrl(), /Refusing access/);
  } finally {
    process.env.TEST_DATABASE_URL = before;
  }
});

test("QA-01 membership switching rotates the session and excludes the previous company", async () => {
  const f = await fixture();
  await db.membership.create({
    data: { userId: f.owner.userId, companyId: f.otherCompanyId, role: "COMPANY_ADMIN" },
  });
  const response = await f.owner.post("/auth/switch-company", { companyId: f.otherCompanyId }).expect(200);
  assert.equal(response.body.data.role, "COMPANY_ADMIN");
  const cookie = response.headers["set-cookie"][0].split(";")[0];
  await request(app)
    .get("/api/v1/projects/" + f.projectId)
    .set("Cookie", cookie)
    .expect(404);
  await request(app)
    .get("/api/v1/projects/" + f.otherProjectId)
    .set("Cookie", cookie)
    .expect(200);
  await f.owner.get("/auth/me").expect(401);
});
test("QA-03 platform onboarding, single-use invitation and stale status updates", async () => {
  const f = await fixture();
  const name = "Trial company";
  const created = await f.platform
    .post("/platform/companies", { name, slug: "demo-" + randomUUID(), email: randomUUID() + "@jenga.test" })
    .expect(200);
  const token = new URL(
    (await confirmSubscription(f.platform, created.body.data.companyId)).inviteUrl,
  ).pathname
    .split("/")
    .pop();
  const result = await request(app)
    .post("/api/v1/auth/invites/accept")
    .set("Origin", origin)
    .send({ token, name, password: f.password })
    .expect(200);
  assert.equal(result.body.data.role, "OWNER");
  const id = result.body.data.companyId;
  await f.platform.patch("/platform/companies/" + id, { expectedVersion: 2, memberLimit: 20 }).expect(200);
  await f.platform
    .patch("/platform/companies/" + id, { expectedVersion: 1, status: "SUSPENDED" })
    .expect(409);
});
test("QA-01 composite keys block mismatched company IDs and audit history is immutable", async () => {
  const f = await fixture();
  await assert.rejects(
    db.site.create({ data: { companyId: f.otherCompanyId, projectId: f.projectId, name: "Foreign site" } }),
    { code: "P2003" },
  );
  const event = await db.auditLog.findFirstOrThrow({ where: { companyId: f.companyId } });
  await assert.rejects(db.auditLog.update({ where: { id: event.id }, data: { action: "tampered" } }));
  assert.equal((await db.auditLog.findUniqueOrThrow({ where: { id: event.id } })).action, event.action);
});
// Only for the controlled single-page PDFKit fixture below. The standard
// Helvetica font emits the ASCII total and amounts as hex text in TJ arrays.
function financeText(bytes: Buffer) {
  const source = bytes.toString("latin1");
  const streams = source.matchAll(/\/Filter \/FlateDecode\s*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g);
  const cells: string[] = [];
  for (const stream of streams) {
    const operators = inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1");
    for (const [, runs] of operators.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      const hex = Array.from(runs.matchAll(/<([0-9a-f]+)>/gi), (run) => run[1]).join("");
      cells.push(Buffer.from(hex, "hex").toString("latin1"));
    }
  }
  return cells;
}

test("QA-09 nonzero decimal postings match dashboard, ledger, budget and authenticated exports", async () => {
  const f = await fixture();
  const query = "?projectId=" + f.projectId;
  const proof = async (kind: string, actor: typeof f.owner) => {
    const file = Buffer.from("%PDF-1.7\n% test\n%%EOF");
    const fields: Record<string, string> = { projectId: f.projectId, kind };
    if (kind === "EXPENSE") fields.siteId = f.siteId;
    return (await actor.upload("/attachments", fields, file, "sample.pdf").expect(200)).body.data.id;
  };
  const common = { projectId: f.projectId, date: "2026-01-01", currency: "TZS" };
  const funding = await f.accountant
    .post("/funding", {
      ...common,
      source: "Demo",
      reference: "F-1",
      amount: "100.50",
      evidenceId: await proof("FUNDING", f.accountant),
    })
    .expect(200);
  await f.accountant.post("/funding/" + funding.body.data.id + "/post", { expectedVersion: 1 }).expect(200);
  const row = await f.engineer
    .post("/expenses", {
      ...common,
      siteId: f.siteId,
      budgetLineId: f.lineId,
      payee: "Test",
      description: "Cement bags",
      amount: "15.25",
      evidenceId: await proof("EXPENSE", f.engineer),
    })
    .expect(200);
  const url = "/expenses/" + row.body.data.id;
  await f.engineer.post(url + "/submit", { expectedVersion: 1 }).expect(200);
  await f.manager.post(url + "/approve", { expectedVersion: 2, reason: "Reviewed" }).expect(200);
  await f.accountant
    .post(url + "/post", {
      expectedVersion: 3,
      method: "Cash",
      reference: "P-1",
      proofId: await proof("EXPENSE", f.accountant),
    })
    .expect(200);
  const data = async (path: string) => (await f.owner.get(path + query).expect(200)).body.data;
  const dash = (await data("/dashboard")).projects[0];
  const summary = await data("/finance/summary");
  assert.equal(summary.funding, "100.50");
  assert.equal(summary.cash, dash.cash);
  assert.equal(summary.spent, dash.spent);
  assert.equal(dash.cash, "85.25");
  assert.equal(dash.spent, "15.25");
  assert.equal((await data("/reports/budget")).totals[2], dash.spent);
  assert.equal((await data("/reports/finance")).totals[4], dash.spent);
  const history = await db.financeEvent.findFirstOrThrow({
    where: { companyId: f.companyId, kind: "EXPENSE" },
  });
  await assert.rejects(db.financeEvent.update({ where: { id: history.id }, data: { amount: 999 } }));
  for (const format of ["pdf", "xlsx"]) {
    const exported = await f.owner
      .post("/reports/finance/export" + query + "&format=" + format)
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on("data", (part) => chunks.push(part));
        stream.on("end", () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    if (format === "pdf") {
      const cells = financeText(exported.body);
      const start = cells.lastIndexOf("Total");
      assert.ok(start >= 0, "PDF missing the finance total row");
      assert.deepEqual(cells.slice(start + 1, start + 3), [summary.funding, dash.spent]);
    } else {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(exported.body);
      const total = book.getWorksheet(1)?.lastRow;
      assert.equal(total?.getCell(1).value, "Total");
      assert.equal(total?.getCell(4).value, Number(summary.funding));
      assert.equal(total?.getCell(5).value, Number(dash.spent));
    }
    await f.other.post("/reports/finance/export" + query + "&format=" + format).expect(404);
  }
});
