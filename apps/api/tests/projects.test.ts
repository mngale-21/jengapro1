import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { D } from "../src/ledger.ts";
import { weightedProgress } from "../src/projects.ts";
import { db, fixture } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

const project = {
  name: "Training school",
  location: "Mwanza",
  clientRef: "Demo",
  plannedStart: "2026-12-01",
  plannedEnd: "2027-10-31",
};
const version = { expectedVersion: 1 };
const review = { ...version, reason: "Checked the approved scope" };

test("QA-02 PLANNING blocks project edits without blocking reads or admin status changes", async () => {
  const f = await fixture();
  const url = "/projects/" + f.projectId;
  const members = [f.manager, f.admin];
  for (const member of members) {
    await f.owner
      .patch("/members/" + member.membershipId, { ...version, disabledActions: ["PLANNING"] })
      .expect(200);
  }
  const before = (await f.owner.get(url).expect(200)).body.data;
  const hold = { expectedVersion: before.version, status: "ON_HOLD" };
  for (const member of members) {
    await member.get(url).expect(200);
    const denied = await member.patch(url, { expectedVersion: before.version, notes: "Change" }).expect(403);
    assert.equal(denied.body.error.code, "PERMISSION_DISABLED");
  }
  await f.manager.patch(url, hold).expect(403);
  const mixed = await f.admin.patch(url, { ...hold, blockers: "Delay" }).expect(403);
  assert.equal(mixed.body.error.code, "PERMISSION_DISABLED");
  assert.deepEqual((await f.owner.get(url).expect(200)).body.data, before);
  assert.equal(
    await db.auditLog.count({
      where: { companyId: f.companyId, targetId: f.projectId, action: "project.update" },
    }),
    0,
  );
  await f.admin.patch(url, hold).expect(200);
  await f.owner
    .patch("/members/" + f.manager.membershipId, { expectedVersion: 2, disabledActions: [] })
    .expect(200);
  const updated = await f.manager
    .patch(url, { expectedVersion: before.version + 1, notes: "Reviewed" })
    .expect(200);
  assert.equal(updated.body.data.notes, "Reviewed");
  assert.equal(updated.body.data.status, "ON_HOLD");
});

test("PRJ-01–06: require scoped sites, staff, dates, version and 100% baseline before activation", async () => {
  const f = await fixture();
  await f.store.post("/projects", project).expect(403);
  await f.owner.post("/projects", { ...project, plannedEnd: "2024-01-01" }).expect(400);
  const row = (await f.owner.post("/projects", project).expect(200)).body.data;
  const url = "/projects/" + row.id;
  assert.match(row.code, /^JP-/);
  assert.equal((await f.owner.get(url).expect(200)).body.data.progress, null);
  await f.other.get(url).expect(404);
  await f.engineer.get(url).expect(404);
  await f.manager.post(url + "/sites", { name: "Out of scope" }).expect(404);
  const site = (await f.owner.post(url + "/sites", { name: "North" }).expect(200)).body.data;
  const second = (await f.owner.post(url + "/sites", { name: "South" }).expect(200)).body.data;
  for (const member of [f.manager, f.engineer, f.accountant]) {
    await f.owner
      .patch("/members/" + member.membershipId, {
        ...version,
        assignments: [{ projectId: row.id, ...(member === f.engineer && { siteId: site.id }) }],
      })
      .expect(200);
    assert.equal((await member.get(url).expect(200)).body.data.status, "DRAFT");
  }
  const proposal = {
    siteId: site.id,
    name: "Footings",
    description: "Foundation",
    unit: "m",
    targetQty: "100",
    requirements: "100 bags cement",
    estimatedCost: "2000000",
  };
  await f.engineer.post(url + "/proposals", { ...proposal, siteId: second.id }).expect(404);
  await f.owner.post(url + "/proposals", proposal).expect(403);
  const submitted = (await f.engineer.post(url + "/proposals", proposal).expect(200)).body.data;
  await f.other.get(url + "/proposals").expect(404);
  const packages = url + "/work-packages";
  const pkg = { description: "Foundation", unit: "m", weight: "75", targetQty: "100", dueDate: "2027-04-06" };
  await f.owner.post(packages, { ...pkg, ownerId: f.other.membershipId }).expect(404);
  await f.owner.post(packages, { ...pkg, proposalId: submitted.id }).expect(403);
  const first = (
    await f.manager
      .post(packages, { ...pkg, proposalId: submitted.id, ownerId: f.engineer.membershipId })
      .expect(200)
  ).body.data;
  assert.equal(first.siteId, site.id);
  await f.manager.post(packages, { ...pkg, proposalId: submitted.id }).expect(409);
  const activate = { ...version, status: "ACTIVE" };
  await f.owner.patch(url, activate).expect(409);
  await f.manager.post(url + "/baseline/submit", version).expect(409);
  const roof = (
    await f.manager
      .post(packages, { ...pkg, siteId: second.id, description: "Roof", weight: "25.01" })
      .expect(200)
  ).body.data;
  await f.manager.post(url + "/baseline/submit", version).expect(409);
  await f.manager.patch(packages + "/" + roof.id, { ...version, weight: "25" }).expect(200);
  assert.equal((await f.engineer.get(packages).expect(200)).body.data.length, 1);
  await f.owner.patch(url, activate).expect(409);
  await f.manager.post(url + "/baseline/submit", version).expect(200);
  await f.manager.patch(packages + "/" + first.id, { ...version, targetQty: "5" }).expect(409);
  await f.manager.post(url + "/baseline/approve", { ...review, expectedVersion: 2 }).expect(403);
  await f.owner.post(url + "/baseline/approve", { ...review, expectedVersion: 2 }).expect(200);
  await f.owner.patch(url, { ...activate, expectedVersion: 3 }).expect(409);
  const line = {
    code: "F",
    category: "Foundations",
    amount: "2000000",
    unit: "bag",
    quantity: "100",
    unitCost: "20000",
    siteId: site.id,
  };
  const budget = { reason: "Project estimate", lines: [line] };
  await f.manager.post(url + "/budgets", { ...budget, lines: [{ ...line, amount: "2" }] }).expect(400);
  const file = (
    await f.manager
      .upload("/attachments", { kind: "BUDGET", siteId: site.id, projectId: row.id }, png, "estimate.png")
      .expect(200)
  ).body.data;
  const draft = (
    await f.manager
      .post(url + "/budgets", { ...budget, lines: [{ ...line, evidenceId: file.id }] })
      .expect(200)
  ).body.data;
  await f.accountant.get("/attachments/" + file.id + "/download").expect(200);
  await f.engineer.get("/attachments/" + file.id + "/download").expect(403);
  const path = "/budgets/" + draft.id;
  await f.owner.post(path + "/approve", review).expect(409);
  await f.manager.post(path + "/submit", version).expect(200);
  await f.accountant.post(path + "/approve", { ...review, expectedVersion: 2 }).expect(403);
  await f.accountant.post(path + "/review", { ...review, expectedVersion: 2 }).expect(200);
  await f.owner.post(path + "/approve", { ...review, expectedVersion: 3 }).expect(200);
  await f.manager.patch(url, { ...activate, expectedVersion: 3 }).expect(403);
  await f.owner.patch(url, { ...activate, expectedVersion: 3 }).expect(200);
  await f.engineer
    .post("/daily-reports", {
      ...daily(f, "5"),
      siteId: site.id,
      projectId: row.id,
      materialsUsed: "1 bag",
      entries: [{ workPackageId: first.id, qtyDelta: "5" }],
    })
    .expect(200);
  await f.owner.patch(packages + "/" + first.id, { ...version, targetQty: "500" }).expect(409);
  await f.owner.patch(url, { ...version, status: "ON_HOLD" }).expect(409);
  const milestone = (
    await f.owner.post(url + "/milestones", { name: "Roof done", plannedDate: "2027-02-09" }).expect(200)
  ).body.data;
  const step = url + "/milestones/" + milestone.id;
  await f.owner.patch(step, { ...version, actualDate: "2027-02-08" }).expect(400);
  await f.owner.patch(step, { ...version, startedDate: "2027-02-07" }).expect(200);
  await f.owner.patch(step, { expectedVersion: 2, actualDate: "2027-02-08" }).expect(200);
  assert.equal((await f.owner.get(url + "/milestones")).body.data[0].status, "COMPLETE");
  const dailyId = (await f.owner.get("/daily-reports?projectId=" + row.id)).body.data[0].id;
  await f.engineer.post("/daily-reports/" + dailyId + "/submit", version).expect(200);
  await f.manager.post("/daily-reports/" + dailyId + "/approve", { expectedVersion: 2 }).expect(200);
  assert.equal((await f.owner.get(url)).body.data.progress, "3.75");
  await f.owner.patch(url, { expectedVersion: 4, status: "COMPLETED" }).expect(409);
  const completion = url + "/completion/";
  await f.manager.post(completion + "submit", { ...review, expectedVersion: 4 }).expect(409);
  for (const [workPackageId, siteId, qtyDelta] of [
    [first.id, site.id, "95"],
    [roof.id, second.id, "100"],
  ]) {
    const day = (
      await f.owner
        .post("/daily-reports", {
          ...daily(f, "1", "2026-12-19"),
          projectId: row.id,
          siteId,
          entries: [{ workPackageId, qtyDelta }],
        })
        .expect(200)
    ).body.data;
    await f.owner.post("/daily-reports/" + day.id + "/submit", version).expect(200);
    await f.manager.post("/daily-reports/" + day.id + "/approve", { expectedVersion: 2 }).expect(200);
  }
  assert.equal((await f.owner.get(url)).body.data.progress, "100.00");
  await f.manager.post(completion + "submit", { ...review, expectedVersion: 4 }).expect(200);
  await f.manager.post(completion + "approve", { ...review, expectedVersion: 5 }).expect(403);
  await f.owner.post(completion + "reject", { ...review, expectedVersion: 5 }).expect(200);
  await f.manager.post(completion + "submit", { ...review, expectedVersion: 6 }).expect(200);
  await f.owner.post(completion + "approve", { ...review, expectedVersion: 7 }).expect(200);
  await f.owner.patch(url, { expectedVersion: 8, status: "ARCHIVED" }).expect(200);
  assert.equal((await f.owner.get(url)).body.data.status, "ARCHIVED");
  await f.owner.post(url + "/sites", { name: "Other" }).expect(409);
});

test("PRJ-07: revisions keep approved history and site scope, block self-approval", async () => {
  const f = await fixture();
  const url = "/projects/" + f.projectId + "/budgets";
  const initial = (await f.manager.get(url).expect(200)).body.data[0];
  const lines = initial.lines.map((l: { code: string; siteId: string | null; category: string }) => ({
    code: l.code,
    siteId: l.siteId,
    category: l.category,
    amount: "1500000.52",
  }));
  const input = { reason: "New specification", previousId: initial.id, lines };
  await f.store.get(url).expect(403);
  await f.other.post(url, input).expect(404);
  await f.owner.post(url, input).expect(403);
  await f.manager.post(url, { ...input, previousId: randomUUID() }).expect(409);
  await f.manager.post(url, { ...input, lines: [...lines, lines[0]] }).expect(400);
  const draft = (await f.manager.post(url, input).expect(200)).body.data;
  await f.owner.patch("/projects/" + f.projectId, { ...version, status: "COMPLETED" }).expect(409);
  const approve = "/budgets/" + draft.id + "/approve";
  await f.manager.post("/budgets/" + draft.id + "/submit", version).expect(200);
  const decide = { ...review, expectedVersion: 2 };
  await f.owner.post(approve, decide).expect(409);
  await f.manager.post(approve, decide).expect(403);
  await f.accountant
    .post("/budgets/" + draft.id + "/review", { ...decide, decision: "RECOMMEND" })
    .expect(200);
  const final = { ...decide, expectedVersion: 3 };
  await f.admin.post(approve, final).expect(403);
  await f.owner.post(approve, final).expect(200);
  await f.owner.post(approve, final).expect(409);
  const history = (await f.accountant.get(url).expect(200)).body.data;
  assert.deepEqual(
    history.map((r: { status: string }) => r.status),
    ["APPROVED", "SUPERSEDED"],
  );
  assert.equal(history[1].lines[0].amount, initial.lines[0].amount);
  assert.equal(history[0].lines[0].amount, "1500000.52");
});

test("Accountant corrections and rejection retain snapshots and cannot change an approved baseline", async () => {
  const f = await fixture();
  const url = "/projects/" + f.projectId + "/budgets";
  const initial = (await f.manager.get(url).expect(200)).body.data[0];
  for (const decision of ["CORRECTIONS", "REJECT"]) {
    const draft = (
      await f.manager
        .post(url, {
          previousId: initial.id,
          reason: "Recalculate cement",
          lines: [{ code: "CEMENT", category: "Materials", amount: "1200000" }],
        })
        .expect(200)
    ).body.data;
    const path = "/budgets/" + draft.id;
    await f.manager.post(path + "/submit", version).expect(200);
    const result = (
      await f.accountant
        .post(path + "/review", { decision, expectedVersion: 2, reason: "Check quantities" })
        .expect(200)
    ).body.data;
    assert.equal(result.status, decision === "REJECT" ? "REJECTED" : "CORRECTIONS");
    await f.owner.post(path + "/approve", { ...review, expectedVersion: 3 }).expect(409);
  }
  const history = (await f.owner.get(url).expect(200)).body.data;
  assert.deepEqual(
    history.map((b: { status: string }) => b.status),
    ["REJECTED", "CORRECTIONS", "APPROVED"],
  );
  assert.equal(history[2].id, initial.id);
});

test("QA-08: calculate weighted completion, distinguish an incomplete baseline from 0%", () => {
  const items = [
    { id: "walls", weight: 75, targetQty: 30 },
    { id: "roof", weight: 25, targetQty: 200 },
  ];
  const quantities = new Map([
    ["walls", new D("15")],
    ["roof", new D("20")],
  ]);
  assert.equal(weightedProgress(items, quantities), "40.00");
  assert.equal(weightedProgress(items, new Map()), "0.00");
  assert.equal(weightedProgress(items.slice(0, 1), quantities), null);
});

type Setup = Awaited<ReturnType<typeof fixture>>;
function daily(f: Setup, amount: string, date = "2026-12-18") {
  return {
    projectId: f.projectId,
    siteId: f.siteId,
    reportDate: date,
    workDone: "Pour slab",
    manpower: 6,
    entries: [{ workPackageId: f.packageId, qtyDelta: amount }],
  };
}

test("QA-08: only approvals affect progress, revisions preserve source quantities on rejected excess", async () => {
  const f = await fixture();
  const url = "/daily-reports";
  const progress = async () => (await f.owner.get("/projects/" + f.projectId).expect(200)).body.data.progress;
  const create = async (amount: string, previousId?: string) => {
    const row = (await f.supervisor.post(url, { ...daily(f, amount), previousId }).expect(200)).body.data;
    await f.supervisor.post(url + "/" + row.id + "/submit", version).expect(200);
    return row.id;
  };
  const decision = { expectedVersion: 2 };
  const a = await create("40.01");
  await f.engineer.post(url, daily(f, "5")).expect(409);
  await f.supervisor.post(url + "/" + a + "/approve", decision).expect(403);
  assert.equal(await progress(), "0.00");
  await f.manager.post(url + "/" + a + "/approve", decision).expect(200);
  assert.equal(await progress(), "40.01");
  await f.manager.post(url + "/" + a + "/publish", { expectedVersion: 3 }).expect(200);
  const b = await create("101", a);
  await f.manager.post(url + "/" + b + "/approve", decision).expect(409);
  assert.equal(await progress(), "40.01");
  await f.manager.post(url + "/" + b + "/reject", { ...decision, reason: "Over target" }).expect(200);
  const c = await create("55", b);
  await f.manager.post(url + "/" + c + "/approve", decision).expect(200);
  assert.equal(await progress(), "55.00");
  const list = url + "?projectId=" + f.projectId;
  await f.other.get(list).expect(404);
  await f.store.get(list).expect(403);
  const rows = (await f.owner.get(list).expect(200)).body.data;
  assert.equal(rows.length, 3);
  assert.equal(rows[2].status, "PUBLISHED");
  assert.ok(rows[2].supersededAt);
});

test("QA-08: concurrent approvals at different sites cannot collectively exceed a work package", async () => {
  const f = await fixture();
  const both = await Promise.all(
    [f.siteId, f.secondSiteId].map(async (siteId) => {
      const row = (await f.engineer.post("/daily-reports", { ...daily(f, "60"), siteId }).expect(200)).body
        .data;
      const url = "/daily-reports/" + row.id;
      await f.engineer.post(url + "/submit", version).expect(200);
      return url;
    }),
  );
  const responses = await Promise.all(
    both.map((url) => f.manager.post(url + "/approve", { expectedVersion: 2 })),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await f.owner.get("/projects/" + f.projectId)).body.data.progress, "60.00");
});

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
test("QA-01 and QA-12: validate bytes, size, tenant, role, site, staged ownership and file binding", async () => {
  const f = await fixture();
  const fields = { projectId: f.projectId, siteId: f.siteId, kind: "REPORT" };
  const path = "/attachments";
  await f.supervisor.upload(path, fields, Buffer.from("pretend image"), "not.png").expect(400);
  await f.supervisor.upload(path, fields, png, "spoof.pdf").expect(400);
  await f.supervisor.upload(path, fields, Buffer.alloc(10 * 1024 * 1024 + 1), "large.png").expect(413);
  await f.other.upload(path, fields, png, "sample.png").expect(404);
  await f.store.upload(path, fields, png, "sample.png").expect(403);
  const key = randomUUID();
  const image = (await f.supervisor.upload(path, fields, png, "sample.png", key).expect(200)).body.data;
  assert.equal(image.bytes, png.length);
  assert.equal(image.objectKey, undefined);
  const replay = (await f.supervisor.upload(path, fields, png, "sample.png", key).expect(200)).body.data;
  assert.equal(replay.id, image.id);
  const url = path + "/" + image.id + "/download";
  await f.supervisor.get(url).expect(404);
  const report = { ...daily(f, "15"), fileIds: [image.id] };
  await f.supervisor.post("/daily-reports", { ...report, siteId: f.secondSiteId }).expect(404);
  await f.engineer.post("/daily-reports", report).expect(404);
  await f.supervisor.post("/daily-reports", report).expect(200);
  await f.supervisor.post("/daily-reports", { ...report, reportDate: "2026-12-19" }).expect(404);
  await f.other.get(url).expect(404);
  await f.store.get(url).expect(403);
  const response = await f.manager
    .get(url)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  assert.equal(response.headers["content-type"], "image/png");
  assert.deepEqual(response.body, png);
});
