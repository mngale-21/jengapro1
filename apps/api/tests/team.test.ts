import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { app } from "../src/app.ts";
import { origin } from "../src/env.ts";
import { db, fixture } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

test("team directory searches and paginates only this company's profiles, including archived members", async () => {
  const f = await fixture();
  const url = "/members/" + f.engineer.membershipId;
  const data = { displayName: "Mwana Jaribio", phone: "+255 000 000 000", expectedVersion: 1 };
  await f.other.patch(url, data).expect(404);
  await f.platform.get("/members").expect(403);
  await f.store.get(url + "/activity").expect(403);
  await f.other.get(url + "/activity").expect(404);
  await f.owner.patch(url, { email: randomUUID() + "@jenga.test" }).expect(400);
  await f.owner.patch(url, { phone: "12345ab" }).expect(400);
  await f.owner.patch(url, data).expect(200);
  await f.owner.patch(url, { ...data, displayName: "Stale" }).expect(409);
  const query = "/members?q=JARIbio&role=SITE_ENGINEER&status=ACTIVE&pageSize=1&withTotal=1";
  const profile = (await f.owner.get(query).expect(200)).body.data;
  assert.equal(profile.total, 1);
  assert.equal(profile.rows[0].name, data.displayName);
  assert.equal(profile.rows[0].phone, data.phone);
  assert.equal(profile.rows[0].email, f.engineer.email);
  assert.ok("lastLoginAt" in profile.rows[0]);
  assert.deepEqual((await f.other.get(query).expect(200)).body.data.rows, []);
  assert.deepEqual((await f.owner.get(query + "&page=2").expect(200)).body.data.rows, []);
  const user = await db.user.findUniqueOrThrow({ where: { id: f.engineer.userId }, select: { name: true } });
  assert.notEqual(user.name, data.displayName);
  await f.owner.patch(url, { status: "ARCHIVED", expectedVersion: 2 }).expect(200);
  await f.engineer.get("/projects").expect(401);
  await f.owner.post(url + "/reset").expect(409);
  assert.equal(
    (await f.owner.get("/members?q=Jari&status=ARCHIVED").expect(200)).body.data[0].id,
    f.engineer.membershipId,
  );
  const history = (await f.owner.get(url + "/activity?pageSize=1").expect(200)).body.data;
  assert.equal(history.rows[0].action, "member.updated");
  assert.equal(history.rows[0].byMember, false);
  assert.ok(history.total >= 2);
  assert.ok(!("details" in history.rows[0]));
  await f.owner.patch(url, { status: "ACTIVE", expectedVersion: 3 }).expect(200);
  await f.engineer.get("/projects").expect(401);
  await f.accountant.get("/projects").expect(200);
});

test("employee suspension terminates access, password reset is private and administrator grants are owner-only", async () => {
  const f = await fixture();
  const url = "/members/" + f.manager.membershipId;
  const ownerUrl = "/members/" + f.owner.membershipId;
  await f.admin.patch(url, { role: "COMPANY_ADMIN" }).expect(403);
  await f.owner.patch(url, { role: "OWNER" }).expect(400);
  await f.owner.patch(url, { disabledActions: ["OWNER"] }).expect(400);
  await f.owner.patch(ownerUrl, { status: "ARCHIVED" }).expect(403);
  await f.admin.post(ownerUrl + "/reset").expect(403);
  await f.other.post(url + "/reset").expect(404);
  await f.manager.post(url + "/reset").expect(403);
  const key = randomUUID();
  const result = (await f.owner.post(url + "/reset", {}, key).expect(200)).body.data;
  assert.deepEqual(Object.keys(result), ["deliveryStatus"]);
  assert.ok(result.deliveryStatus);
  await f.owner.post(url + "/reset", {}, key).expect(200);
  assert.equal(
    await db.auditLog.count({
      where: { companyId: f.companyId, action: "member.reset_requested", targetId: f.manager.membershipId },
    }),
    1,
  );
  await f.owner.patch(url, { status: "SUSPENDED", expectedVersion: 1 }).expect(200);
  await f.manager.get("/auth/me").expect(401);
  await f.owner.patch(url, { status: "ACTIVE", expectedVersion: 2 }).expect(200);
  await f.manager.get("/auth/me").expect(401);
  await request(app)
    .post("/api/v1/auth/login")
    .set("Origin", origin)
    .send({ email: f.manager.email, password: f.password })
    .expect(200);
  const row = (await f.owner.get("/members?role=PROJECT_MANAGER").expect(200)).body.data[0];
  assert.ok(row.lastLoginAt);
});

test("role changes narrow grants, assignment changes are deduplicated, validated and audited", async () => {
  const f = await fixture();
  const url = "/members/" + f.engineer.membershipId;
  const scope = { projectId: f.projectId };
  const site = { ...scope, siteId: f.siteId };
  await f.owner.patch(url, { assignments: [scope, scope] }).expect(400);
  await f.owner.patch(url, { assignments: [scope, site] }).expect(400);
  await f.owner.patch(url, { assignments: [{ projectId: f.otherProjectId }] }).expect(404);
  await f.owner.patch(url, { role: "STOREKEEPER", assignments: [scope] }).expect(400);
  await f.owner
    .patch(url, {
      role: "PROCUREMENT_OFFICER",
      assignments: [scope],
      disabledActions: ["REPORTS"],
      expectedVersion: 1,
    })
    .expect(200);
  const row = (
    await f.owner
      .get("/members?role=PROCUREMENT_OFFICER&q=" + encodeURIComponent(f.engineer.email))
      .expect(200)
  ).body.data[0];
  assert.deepEqual(row.disabledActions, ["REPORTS"]);
  assert.equal(row.assignments[0].projectId, f.projectId);
  const event = await db.auditLog.findFirstOrThrow({
    where: { companyId: f.companyId, targetId: f.engineer.membershipId, action: "member.updated" },
  });
  assert.equal((event.details as { assignmentsChanged: boolean }).assignmentsChanged, true);
  await f.owner.patch(url, { role: "SITE_ENGINEER", expectedVersion: 2 }).expect(200);
  assert.equal(
    await db.assignment.count({ where: { companyId: f.companyId, membershipId: f.engineer.membershipId } }),
    0,
  );
  await f.engineer.get("/projects/" + f.projectId).expect(404);
});

test("pending invitations expire independently, can be resent and revoked only by authorized administrators", async () => {
  const f = await fixture();
  const email = randomUUID() + "@jenga.test";
  const body = { email, name: "Test Person", role: "COMPANY_ADMIN", phone: "+255000000000" };
  await f.admin.post("/invites", body).expect(403);
  const original = (await f.owner.post("/invites", body).expect(200)).body.data;
  const path = "/invites/" + original.invitationId;
  await f.other.post(path + "/resend").expect(404);
  await f.admin.post(path + "/revoke").expect(403);
  await f.admin.post("/invites", { ...body, role: "ACCOUNTANT" }).expect(403);
  await db.invite.update({ where: { id: original.invitationId }, data: { expiresAt: new Date(0) } });
  const expired = (await f.owner.get("/invites?status=EXPIRED&withTotal=1").expect(200)).body.data;
  assert.equal(expired.total, 1);
  assert.equal(expired.rows[0].status, "PENDING");
  assert.equal(expired.rows[0].invitationStatus, "EXPIRED");
  assert.ok(!("tokenHash" in expired.rows[0]));
  const renewed = (await f.owner.post(path + "/resend").expect(200)).body.data;
  assert.notEqual(renewed.invitationId, original.invitationId);
  await f.owner.post(path + "/revoke").expect(404);
  const next = "/invites/" + renewed.invitationId;
  await f.owner.post(next + "/revoke").expect(200);
  await f.owner.post(next + "/resend").expect(404);
  assert.deepEqual((await f.owner.get("/invites?status=PENDING").expect(200)).body.data, []);
  const token = new URL(renewed.inviteUrl).pathname.split("/").pop();
  await request(app)
    .post("/api/v1/auth/invites/accept")
    .set("Origin", origin)
    .send({ token, name: body.name, password: f.password })
    .expect(409);
});
