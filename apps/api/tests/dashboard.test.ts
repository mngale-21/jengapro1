import { test, after } from "node:test";
import { strict as assert } from "node:assert";
import { db, fixture } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function read(actor: Fixture["owner"], projectId: string) {
  return (await actor.get("/dashboard?projectId=" + projectId).expect(200)).body.data;
}
const kinds = (dashboard: { pending: { kind: string }[] }) => dashboard.pending.map((p) => p.kind).sort();

test("QA-02 | a company admin loses portfolio finances immediately on revocation", async () => {
  const { owner, admin, projectId, otherProjectId } = await fixture();
  const member = `/members/${admin.membershipId}`;
  const before = await read(admin, projectId);
  assert.equal(before.portfolio.projects[0].budget, "1000000.00");

  await owner.patch(member, { expectedVersion: 1, disabledActions: ["FINANCE"] }).expect(200);
  const limited = await read(admin, projectId);
  assert.equal(limited.projects[0].id, projectId);
  assert.equal(limited.projects[0].budget, undefined);
  assert.equal(limited.portfolio, undefined);
  assert.deepEqual(limited.categories, []);
  assert.deepEqual(limited.trend, []);
  await admin.get(`/dashboard?projectId=${otherProjectId}`).expect(404);
  assert.equal((await read(owner, projectId)).portfolio.budget, "1000000.00");

  await owner.patch(member, { expectedVersion: 2, disabledActions: [] }).expect(200);
  assert.equal((await read(admin, projectId)).portfolio.budget, before.portfolio.budget);
});

test("dashboards project role-specific data and only actionable budget decisions", async () => {
  const f = await fixture();
  const { projectId, companyId } = f;
  const owner = await read(f.owner, projectId);
  assert.equal(owner.portfolio.active, 1);
  assert.equal(owner.portfolio.team, 8);
  assert.equal(owner.portfolio.budget, "1000000.00");
  assert.equal(owner.portfolio.spent, "0.00");
  assert.equal(owner.portfolio.projects.length, 1);
  assert.equal(owner.projects[0].available, "1000000.00");
  assert.equal(owner.projects[0].cash, "0.00");
  const pm = await read(f.manager, projectId);
  assert.equal(pm.manager.budget.status, "APPROVED");
  assert.equal(pm.portfolio, undefined);
  assert.equal(pm.work[0].assigned, true);
  const engineering = await read(f.engineer, projectId);
  assert.equal(engineering.engineer.pendingRequests, 0);
  assert.equal(engineering.work[0].assigned, false);
  const store = await read(f.store, projectId);
  assert.equal(store.stock.received, 0);
  assert.equal(store.projects[0].budget, undefined);
  assert.equal(store.portfolio, undefined);
  assert.equal(store.work, undefined);
  const accounts = await read(f.accountant, projectId);
  assert.deepEqual(accounts.history, []);
  assert.equal(accounts.projects[0].funding, "0.00");
  assert.equal(accounts.work, undefined);
  const supervisor = await read(f.supervisor, projectId);
  assert.equal(supervisor.pendingReports, 0);
  assert.equal(supervisor.projects[0].spent, undefined);
  assert.equal(supervisor.stock, undefined);
  assert.equal(supervisor.engineer, undefined);
  const draft = await db.budgetRevision.create({
    data: { companyId, projectId, revision: 2, reason: "Reviewed materials", requesterId: f.manager.userId },
  });
  assert.deepEqual(kinds(await read(f.owner, projectId)), []);
  assert.deepEqual(kinds(await read(f.manager, projectId)), ["submitBudget"]);
  await f.manager.post("/budgets/" + draft.id + "/submit", { expectedVersion: 1 }).expect(200);
  assert.deepEqual(kinds(await read(f.owner, projectId)), []);
  assert.deepEqual(kinds(await read(f.manager, projectId)), []);
  assert.deepEqual(kinds(await read(f.accountant, projectId)), ["checkBudget"]);
  await f.accountant
    .post("/budgets/" + draft.id + "/review", { expectedVersion: 2, reason: "Calculated" })
    .expect(200);
  assert.deepEqual(kinds(await read(f.accountant, projectId)), []);
  assert.deepEqual(kinds(await read(f.owner, projectId)), ["budget"]);
  assert.deepEqual(kinds(await read(f.other, f.otherProjectId)), []);
  await f.platform.get("/dashboard?projectId=" + projectId).expect(403);
});

test("approved quantities and reports stay within the assigned sites across dashboards and exports", async () => {
  const f = await fixture();
  const { projectId, siteId, secondSiteId } = f;
  const q = "?projectId=" + projectId;
  const draft = await f.supervisor
    .post("/daily-reports", {
      projectId,
      siteId,
      reportDate: "2026-04-02",
      workDone: "Concrete placed",
      materialsUsed: "Cement, water",
      blockers: "Heavy rain",
      manpower: 5,
      entries: [{ workPackageId: f.packageId, qtyDelta: "40" }],
    })
    .expect(200);
  assert.deepEqual(kinds(await read(f.supervisor, projectId)), ["submitReport"]);
  const url = "/daily-reports/" + draft.body.data.id;
  await f.supervisor.post(url + "/submit", { expectedVersion: 1 }).expect(200);
  const manager = await read(f.manager, projectId);
  assert.deepEqual(kinds(manager), ["report"]);
  assert.equal(manager.projects[0].progress, "0.00");
  assert.equal(manager.observations[0].blockers, "Heavy rain");
  assert.equal((await read(f.supervisor, projectId)).pendingReports, 1);
  await f.manager.post(url + "/approve", { expectedVersion: 2, reason: "Checked" }).expect(200);
  const approved = await read(f.supervisor, projectId);
  assert.equal(approved.work[0].completed, "40.000");
  assert.equal(approved.projects[0].progress, "40.00");
  const work = (await f.owner.get("/reports/work" + q).expect(200)).body.data;
  assert.equal(work.totals[6], approved.projects[0].progress);
  const daily = (await f.owner.get("/reports/progress" + q).expect(200)).body.data;
  assert.equal(daily.rows[0][5], "Cement, water");
  assert.match(daily.rows[0][4], /40\.000/);
  await f.store.get("/reports/work" + q).expect(403);
  await f.other.post("/reports/work/export" + q + "&format=pdf").expect(404);
  await f.owner
    .patch("/members/" + f.supervisor.membershipId, {
      expectedVersion: 1,
      assignments: [{ projectId, siteId: secondSiteId }],
    })
    .expect(200);
  const limited = await read(f.supervisor, projectId);
  assert.equal(limited.projects[0].progress, "0.00");
  assert.deepEqual(limited.observations, []);
  assert.deepEqual(limited.reports, []);
  assert.deepEqual((await f.supervisor.get("/reports/progress" + q).expect(200)).body.data.rows, []);
});
