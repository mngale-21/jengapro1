import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { db, fixture } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const task = {
  title: "Inspect masonry",
  description: "Check the door openings",
  plannedStart: "2026-04-06",
  dueDate: "2026-04-07",
  priority: "HIGH",
};
const work = { progress: 40, status: "IN_PROGRESS", expectedVersion: 1 };
const done = { progress: 100, status: "SUBMITTED", expectedVersion: 1 };

test("Manager assigns scoped tasks, dependencies gate execution, employee updates, manager reviews, verified progress stays separate", async () => {
  const f = await fixture();
  const input = {
    ...task,
    projectId: f.projectId,
    workPackageId: f.packageId,
    assigneeId: f.engineer.membershipId,
  };
  const url = "/tasks?projectId=" + f.projectId;
  await f.platform.get(url).expect(403);
  await f.other.get(url).expect(404);
  await f.store.post("/tasks", input).expect(403);
  await f.manager.post("/tasks", { ...input, projectId: f.otherProjectId }).expect(404);
  await f.manager.post("/tasks", { ...input, assigneeId: f.other.membershipId }).expect(404);
  await f.manager.post("/tasks", { ...input, assigneeId: f.manager.membershipId }).expect(403);
  await f.manager.post("/tasks", { ...input, dueDate: "2029-04-14" }).expect(400);
  await f.manager.post("/tasks", { ...input, predecessors: [randomUUID()] }).expect(404);
  const file = (
    await f.manager
      .upload("/attachments", { kind: "TASK", projectId: f.projectId }, png, "drawing.png")
      .expect(200)
  ).body.data;
  const download = "/attachments/" + file.id + "/download";
  const key = randomUUID();
  const request = { ...input, attachments: [file.id] };
  const first = (await f.manager.post("/tasks", request, key).expect(200)).body.data;
  assert.equal((await f.manager.post("/tasks", request, key).expect(200)).body.data.id, first.id);
  await f.manager.post("/tasks", request).expect(404);
  await f.engineer.get(download).expect(200);
  await f.store.get(download).expect(404);
  await f.other.get(download).expect(404);
  const next = (
    await f.owner
      .post("/tasks", {
        ...input,
        predecessors: [first.id],
        title: "Plaster",
        assigneeId: f.supervisor.membershipId,
      })
      .expect(200)
  ).body.data;
  const path = "/tasks/" + first.id;
  const dependent = "/tasks/" + next.id;
  await f.other.post(path + "/comment", { expectedVersion: 1, comment: "Out of scope" }).expect(404);
  await f.supervisor.post(dependent + "/update", work).expect(409);
  assert.equal((await f.store.get(url).expect(200)).body.data.rows.length, 0);
  assert.equal(
    (await f.manager.get(url + "&q=plaster&pageSize=1").expect(200)).body.data.rows[0].id,
    next.id,
  );
  assert.equal((await f.engineer.get(url).expect(200)).body.data.rows.length, 1);
  assert.equal((await f.supervisor.get(url).expect(200)).body.data.rows[0].predecessors[0].title, undefined);
  await f.manager.post(path + "/update", work).expect(403);
  await f.supervisor.post(path + "/update", work).expect(404);
  await f.engineer.post(path + "/update", { ...done, progress: 99 }).expect(400);
  const updates = await Promise.all([
    f.engineer.post(path + "/update", work),
    f.engineer.post(path + "/update", work),
  ]);
  assert.deepEqual(updates.map((r) => r.status).sort(), [200, 409]);
  await f.engineer.post(path + "/update", { ...work, status: "ON_HOLD", expectedVersion: 2 }).expect(200);
  await f.engineer.post(path + "/comment", { comment: "Drawings received", expectedVersion: 3 }).expect(200);
  await f.engineer.post(path + "/update", { ...done, expectedVersion: 4 }).expect(200);
  await f.engineer.post(path + "/approve", { expectedVersion: 5 }).expect(403);
  await f.manager.post(path + "/reject", { expectedVersion: 5 }).expect(400);
  await f.manager.post(path + "/reject", { expectedVersion: 5, comment: "Check lintel" }).expect(200);
  await f.engineer.post(path + "/update", { ...done, expectedVersion: 6 }).expect(200);
  await f.manager.post(path + "/approve", { expectedVersion: 7 }).expect(200);
  await f.owner.post(path + "/reopen", { expectedVersion: 8, comment: "Repeat check" }).expect(200);
  await f.manager
    .post(path + "/reassign", {
      expectedVersion: 9,
      comment: "Team rotation",
      assigneeId: f.store.membershipId,
    })
    .expect(200);
  await f.engineer.get(download).expect(404);
  await f.store.get(download).expect(200);
  await f.engineer.post(path + "/update", { ...done, expectedVersion: 10 }).expect(404);
  await f.store.post(path + "/update", { ...done, expectedVersion: 10 }).expect(200);
  await f.manager.post(path + "/approve", { expectedVersion: 11 }).expect(200);
  await f.supervisor.post(dependent + "/update", work).expect(200);
  await f.manager.post(path + "/reopen", { expectedVersion: 12, comment: "Repeat check" }).expect(409);
  const [completed] = (await f.manager.get(url + "&status=COMPLETED").expect(200)).body.data.rows;
  assert.equal(completed.comments.length, 11);
  assert.equal(completed.attachments[0].id, file.id);
  assert.equal((await f.owner.get("/projects/" + f.projectId).expect(200)).body.data.progress, "0.00");
});

test("Draft project PM can add a field worker at a site without editing roles or granting project-wide access", async () => {
  const f = await fixture();
  const project = (
    await f.owner
      .post("/projects", {
        name: "Annex",
        clientRef: "Pilot",
        location: "Dar",
        plannedStart: "2026-01-01",
        plannedEnd: "2026-12-31",
      })
      .expect(200)
  ).body.data;
  const base = "/projects/" + project.id;
  const team = base + "/task-team";
  const site = (await f.owner.post(base + "/sites", { name: "Wing A" }).expect(200)).body.data;
  const other = (await f.owner.post(base + "/sites", { name: "Wing B" }).expect(200)).body.data;
  await f.manager.get(team).expect(404);
  await f.owner
    .patch("/members/" + f.manager.membershipId, {
      expectedVersion: 1,
      assignments: [{ projectId: project.id }],
    })
    .expect(200);
  const member = (await f.manager.get(team).expect(200)).body.data.find(
    (m: { id: string }) => m.id === f.engineer.membershipId,
  );
  assert.equal(member.email, undefined);
  assert.deepEqual(member.assignments, []);
  const input = { membershipId: member.id, expectedVersion: member.version, siteId: site.id };
  await f.manager.post(team, { ...input, role: "OWNER" }).expect(400);
  await f.manager.post(team, { ...input, membershipId: f.accountant.membershipId }).expect(404);
  await f.manager.post(team, { ...input, membershipId: f.other.membershipId }).expect(404);
  await f.manager.post(team, { ...input, siteId: f.siteId }).expect(404);
  await f.manager.post(team, input).expect(200);
  await f.manager.post(team, input).expect(409);
  await f.engineer.get(team).expect(403);
  await f.engineer.get("/projects/" + f.projectId).expect(200);
  assert.deepEqual(
    (await f.engineer.get(base + "/sites").expect(200)).body.data.map((s: { id: string }) => s.id),
    [site.id],
  );
  const pkg = { description: "Crane", unit: "m", weight: "5", targetQty: "100", dueDate: "2026-06-06" };
  const a = (await f.manager.post(base + "/work-packages", { ...pkg, siteId: site.id }).expect(200)).body
    .data;
  const b = (await f.manager.post(base + "/work-packages", { ...pkg, siteId: other.id }).expect(200)).body
    .data;
  const assign = { ...task, projectId: project.id, assigneeId: f.engineer.membershipId };
  await f.manager.post("/tasks", { ...assign, workPackageId: b.id }).expect(404);
  const draft = (await f.manager.post("/tasks", { ...assign, workPackageId: a.id }).expect(200)).body.data;
  await f.manager
    .patch(base + "/work-packages/" + a.id, { expectedVersion: 1, dueDate: "2026-02-01" })
    .expect(409);
  await f.engineer.post("/tasks/" + draft.id + "/update", done).expect(409);
  await f.engineer
    .post("/tasks/" + draft.id + "/comment", { expectedVersion: 1, comment: "Ready to start" })
    .expect(200);
});
