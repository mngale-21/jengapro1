import { test, after } from "node:test";
import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import ExcelJS from "exceljs";
import { app } from "../src/app.ts";
import { db, fixture } from "./helpers.ts";
import { sha } from "../src/core.ts";
import { origin } from "../src/env.ts";

after(async () => {
  await db.$disconnect();
});
const publicPost = (path: string, body: object) =>
  request(app)
    .post("/api/v1/auth/" + path)
    .set("Origin", origin)
    .send(body);

test("sessions enforce origin, CSRF, expiration, switch scope and logout", async () => {
  const f = await fixture();
  const login = { email: f.owner.email, password: f.password };
  await request(app).post("/api/v1/auth/login").send(login).expect(403);
  await publicPost("login", { ...login, password: "not a valid password" }).expect(401);
  const r = await publicPost("login", login).expect(200);
  assert.ok(!JSON.stringify(r.body).includes("passwordHash"));
  const cookie = r.headers["set-cookie"][0] as string;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  await request(app).get("/api/v1/auth/me").set("Cookie", cookie.split(";")[0]).expect(200);
  await request(app)
    .post("/api/v1/auth/logout")
    .set("Cookie", cookie.split(";")[0])
    .set("Origin", origin)
    .expect(403);
  await f.owner.post("/auth/switch-company", { companyId: f.otherCompanyId }).expect(403);
  await f.owner.post("/auth/logout").expect(200);
  await f.owner.get("/auth/me").expect(401);
  await db.session.updateMany({ where: { userId: f.engineer.userId }, data: { lastSeen: new Date(0) } });
  await f.engineer.get("/projects").expect(401);
});

test("platform, tenant and site isolation cover direct lookups and exports", async () => {
  const f = await fixture();
  await f.owner.get("/platform/companies").expect(403);
  await f.platform.get("/projects").expect(403);
  await f.platform.get("/platform/companies").expect(200);
  await f.other.get("/projects/" + f.projectId).expect(404);
  await f.other.get("/dashboard?projectId=" + f.projectId).expect(404);
  await f.other.post("/reports/finance/export?format=pdf&projectId=" + f.projectId).expect(404);
  await f.store.get("/reports/budget?projectId=" + f.projectId).expect(403);
  const dash = (await f.store.get("/dashboard?projectId=" + f.projectId).expect(200)).body.data;
  assert.equal(dash.projects[0].budget, undefined);
  await f.store.get("/members").expect(403);
  await f.owner
    .patch("/members/" + f.store.membershipId, {
      assignments: [{ projectId: f.otherProjectId, siteId: f.siteId }],
    })
    .expect(404);
  await f.owner.patch("/members/" + f.store.membershipId, { status: "REVOKED" }).expect(200);
  await f.store.get("/projects").expect(401);
  await f.platform
    .patch("/platform/companies/" + f.companyId, { status: "SUSPENDED", expectedVersion: 1 })
    .expect(200);
  await f.owner.get("/projects").expect(401);
  await f.platform
    .patch("/platform/companies/" + f.companyId, { status: "ACTIVE", expectedVersion: 2 })
    .expect(200);
  await f.owner.get("/projects").expect(401);
  await f.other.get("/projects").expect(200);
});

test("invites expire, cannot be reused or escalated, and reset revokes sessions", async () => {
  const f = await fixture();
  const address = randomUUID() + "@jenga.test";
  const make = async () =>
    new URL(
      (await f.owner.post("/invites", { email: address, role: "STOREKEEPER" }).expect(200)).body.data
        .inviteUrl,
    ).pathname
      .split("/")
      .pop() ?? "";
  await f.owner.post("/invites", { email: address, role: "PLATFORM_ADMIN" }).expect(400);
  const old = await make();
  await db.invite.updateMany({
    where: { companyId: f.companyId, email: address },
    data: { expiresAt: new Date(0) },
  });
  const body = { token: old, name: "New member", password: f.password };
  await publicPost("invites/accept", body).expect(409);
  body.token = await make();
  const pair = await Promise.all([publicPost("invites/accept", body), publicPost("invites/accept", body)]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
  const token = randomBytes(32).toString("hex");
  await db.reset.create({
    data: { userId: f.owner.userId, expiresAt: new Date(Date.now() + 60000), tokenHash: sha(token) },
  });
  const reset = { token, password: randomBytes(20).toString("hex") };
  await publicPost("reset/confirm", reset).expect(200);
  await publicPost("reset/confirm", reset).expect(409);
  await f.owner.get("/auth/me").expect(401);
});

test("dashboard, report preview and typed workbook agree, PDF is downloadable", async () => {
  const f = await fixture();
  const query = "?projectId=" + f.projectId;
  const view = (await f.owner.get("/dashboard" + query).expect(200)).body.data.projects[0];
  const report = (await f.owner.get("/reports/budget" + query).expect(200)).body.data;
  assert.equal(report.totals[1], view.budget);
  assert.equal(report.totals[2], view.spent);
  const read = (format: string) =>
    f.owner
      .post("/reports/budget/export" + query + "&format=" + format)
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on("data", (chunk) => chunks.push(chunk));
        stream.on("end", () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
  const xlsx = await read("xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(xlsx.body);
  const sheet = book.getWorksheet(1);
  assert.ok(sheet?.lastRow);
  assert.equal(sheet.lastRow.getCell(2).value, Number(view.budget));
  assert.equal(sheet.lastRow.getCell(3).value, Number(view.spent));
  const pdf = await read("pdf");
  assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
});
