import { test, after } from "node:test";
import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import request from "supertest";
import ExcelJS from "exceljs";
import { app } from "../src/app.ts";
import { db, fixture } from "./helpers.ts";
import { sha } from "../src/core.ts";
import { origin } from "../src/env.ts";
import { linkToken } from "../src/mail.ts";

after(async () => {
  await db.$disconnect();
});
const publicPost = (path: string, body: object) =>
  request(app)
    .post("/api/v1/auth/" + path)
    .set("Origin", origin)
    .send(body);

// Hold only this fixture's account. Release it once both real HTTP requests are
// queued in order, including a second waiter blocked behind the first.
async function raceOnAccount(userId: string, ...requests: ReturnType<typeof publicPost>[]) {
  const pending: Promise<number>[] = [];
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    for (const req of requests) {
      pending.push(req.then((response) => response.status));
      const deadline = Date.now() + 6000;
      while (true) {
        const [row] = await tx.$queryRaw<{ waiting: number }[]>`
          WITH RECURSIVE queue(pid) AS (
            SELECT pg_backend_pid()
            UNION
            SELECT l.pid FROM pg_locks l JOIN queue q ON q.pid = ANY(pg_blocking_pids(l.pid))
            WHERE NOT l.granted
          )
          SELECT (count(*) - 1)::int AS waiting FROM queue`;
        if (row.waiting === pending.length) break;
        assert.ok(Date.now() < deadline, "Timed out waiting for the account lock");
        await delay(20);
      }
    }
  });
  return Promise.all(pending);
}

test("QA-03 recovery | concurrent self-service and administrator requests leave one usable link", async () => {
  const { owner, engineer } = await fixture();
  const { userId, email, membershipId } = engineer;
  const statuses = await raceOnAccount(
    userId,
    publicPost("reset/request", { email }),
    owner.post(`/members/${membershipId}/reset`),
  );
  assert.deepEqual(statuses, [200, 200]);
  const links = await db.reset.findMany({ where: { userId }, select: { id: true, usedAt: true } });
  assert.equal(links.length, 2);
  const current = links.filter((link) => !link.usedAt);
  assert.equal(current.length, 1);
  const old = links.find((link) => link.usedAt);
  assert.ok(old);
  const password = randomBytes(20).toString("hex");
  await publicPost("reset/confirm", { token: linkToken("reset", old.id), password }).expect(409);
  await engineer.get("/auth/me").expect(200);
  const form = { token: linkToken("reset", current[0].id), password };
  const results = await Promise.all([publicPost("reset/confirm", form), publicPost("reset/confirm", form)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  await engineer.get("/auth/me").expect(401);
  await owner.get("/auth/me").expect(200);
});

test("QA-03 recovery | a login that checked the old password cannot outlive a reset", async () => {
  const f = await fixture();
  const { userId, email } = f.owner;
  const login = { email, password: f.password };
  await publicPost("login", login).expect(200);
  assert.equal(await db.session.count({ where: { userId } }), 2);
  const response = await publicPost("reset/request", { email }).expect(200);
  const unknown = await publicPost("reset/request", { email: randomUUID() + "@jenga.test" }).expect(200);
  assert.deepEqual(response.body, { data: { ok: true }, meta: {} });
  assert.deepEqual(unknown.body, response.body);
  const link = await db.reset.findFirstOrThrow({ where: { userId, usedAt: null } });
  const password = randomBytes(20).toString("hex");
  const statuses = await raceOnAccount(
    userId,
    publicPost("reset/confirm", { token: linkToken("reset", link.id), password }),
    publicPost("login", login),
  );
  assert.deepEqual(statuses, [200, 401]);
  assert.equal(await db.session.count({ where: { userId } }), 0);
  await f.owner.get("/auth/me").expect(401);
  await publicPost("login", login).expect(401);
  await publicPost("login", { email, password }).expect(200);
});

test("QA-03 recovery | two previously outstanding reset links cannot both change the password", async () => {
  const { owner } = await fixture();
  const tokens = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
  await db.reset.createMany({
    data: tokens.map((token) => ({
      userId: owner.userId,
      tokenHash: sha(token),
      expiresAt: new Date(Date.now() + 60000),
    })),
  });
  const replies = await Promise.all(
    tokens.map((token) => publicPost("reset/confirm", { token, password: randomBytes(20).toString("hex") })),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await db.reset.count({ where: { userId: owner.userId, usedAt: null } }), 0);
});

test("QA-03 recovery | invitation acceptance and company switching cannot revive a revoked session", async () => {
  const f = await fixture();
  const { email, userId } = f.owner;
  const invite = await f.other.post("/invites", { email, role: "SITE_ENGINEER" }).expect(200);
  const token = linkToken("invite", invite.body.data.invitationId);
  const accept = (password: string) => publicPost("invites/accept", { token, name: "Tester", password });
  async function reset(password: string) {
    await publicPost("reset/request", { email }).expect(200);
    const link = await db.reset.findFirstOrThrow({ where: { userId, usedAt: null } });
    return { token: linkToken("reset", link.id), password };
  }
  const first = await reset(randomBytes(20).toString("hex"));
  const accepting = await raceOnAccount(userId, publicPost("reset/confirm", first), accept(f.password));
  assert.deepEqual(accepting, [200, 401]);
  assert.equal(await db.membership.count({ where: { userId, companyId: f.otherCompanyId } }), 0);
  await accept(first.password).expect(200);

  const login = await publicPost("login", { email, password: first.password }).expect(200);
  const second = await reset(randomBytes(20).toString("hex"));
  const switchCompany = publicPost("switch-company", { companyId: f.otherCompanyId })
    .set("Cookie", login.headers["set-cookie"][0].split(";")[0])
    .set("X-CSRF-Token", login.body.data.csrfToken);
  assert.equal(await db.session.count({ where: { userId } }), 2);
  const switching = await raceOnAccount(userId, publicPost("reset/confirm", second), switchCompany);
  assert.deepEqual(switching, [200, 401]);
  assert.equal(await db.session.count({ where: { userId } }), 0);
  await f.other.get("/auth/me").expect(200);
});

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
