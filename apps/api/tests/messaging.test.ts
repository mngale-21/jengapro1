import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, fixture } from "./helpers.ts";
import { linkToken } from "../src/mail.ts";
import { sha } from "../src/core.ts";
after(() => db.$disconnect());

test("SMTP failures remain visible, private, and retryable without exposing account tokens", async () => {
  const f = await fixture();
  const email = randomUUID() + "@jenga.test";
  const result = (await f.owner.post("/invites", { role: "ACCOUNTANT", email }).expect(200)).body.data;
  assert.equal(result.deliveryStatus, "CONFIG_ERROR");
  const u = await db.user.findUniqueOrThrow({ where: { email } });
  assert.equal(u.status, "PENDING");
  const log = (await f.owner.get("/mail").expect(200)).body.data;
  const row = log.rows.find((r: { recipient: string }) => r.recipient === email);
  assert.equal(row.status, "CONFIG_ERROR");
  assert.equal(row.acceptedAt, null);
  assert.ok(!JSON.stringify(log).includes(linkToken("invite", result.invitationId)));
  await f.engineer.get("/mail").expect(403);
  await f.engineer.post("/mail/verify").expect(403);
  assert.equal((await f.platform.post("/mail/verify").expect(200)).body.data.ok, false);
  const retry = "/mail/" + row.id + "/retry";
  await f.platform.post(retry).expect(404);
  await f.other.post(retry).expect(404);
  await f.owner.post(retry).expect(409);
  await f.owner.post("/members/" + f.engineer.membershipId + "/reset").expect(200);
  const reset = await db.reset.findFirstOrThrow({ where: { userId: f.engineer.userId, usedAt: null } });
  const token = linkToken("reset", reset.id);
  assert.equal(reset.tokenHash, sha(token));
  const form = { token, password: "A1!" + randomUUID() };
  await f.engineer.post("/auth/reset/confirm", form).expect(200);
  await f.engineer.post("/auth/reset/confirm", form).expect(409);
  await f.engineer.get("/projects").expect(401);
  await f.engineer.post("/auth/login", { email: f.engineer.email, password: form.password }).expect(200);
});
test("Only notification recipient can mark read. Disabled actions block direct writes and exports", async () => {
  const f = await fixture();
  const path = "/members/" + f.engineer.membershipId;
  await f.owner
    .patch(path, {
      expectedVersion: 1,
      assignments: [{ projectId: f.projectId }],
      disabledActions: ["TASKS", "FINANCE", "REPORTS"],
    })
    .expect(200);
  const rows = (await f.engineer.get("/notifications").expect(200)).body.data;
  assert.equal(rows[0].kind, "PROJECT");
  const mark = "/notifications/" + rows[0].id + "/read";
  await f.owner.post(mark).expect(404);
  await f.other.post(mark).expect(404);
  await f.engineer.post(mark).expect(200);
  assert.ok((await f.engineer.get("/notifications").expect(200)).body.data[0].readAt);
  await f.engineer.post("/expenses", {}).expect(403);
  await f.engineer.get("/tasks?projectId=" + f.projectId).expect(403);
  await f.engineer.get("/reports/summary?projectId=" + f.projectId).expect(403);
  await f.engineer.post("/reports/summary/export", { projectId: f.projectId }).expect(403);
});
