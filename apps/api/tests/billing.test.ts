import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, fixture, confirmSubscription } from "./helpers.ts";
import { addSubscriptionMonths } from "../src/subscription.ts";
test("Billing | Tanzania calendar handles leap year and end of month", () => {
  assert.equal(
    addSubscriptionMonths(new Date("2024-01-30T22:00:00Z"), 1).toISOString(),
    "2024-02-28T22:00:00.000Z",
  );
});
test("Billing | verify once, scoped receipt, reversal, expiry and renewal", async () => {
  const f = await fixture();
  const url = "/platform/payments";
  const input = {
    companyId: f.companyId,
    amount: "25000.50",
    plan: "Team",
    durationMonths: 2,
    paymentDate: new Date().toISOString().slice(0, 10),
    method: "MPESA",
    reference: randomUUID(),
    notes: "platform only",
  };
  await f.owner.post(url, input).expect(403);
  await f.manager.get("/subscription").expect(403);
  await f.platform.post(url, { ...input, amount: "0" }).expect(400);
  const p = (await f.platform.post(url, input).expect(200)).body.data;
  await f.platform.post(url, { ...input, reference: " " + input.reference.toUpperCase() }).expect(409);
  const endpoint = url + "/" + p.id;
  const one = { expectedVersion: 1 };
  await f.accountant.post(endpoint + "/confirm", one).expect(403);
  const concurrent = await Promise.all([1, 2].map(() => f.platform.post(endpoint + "/confirm", one)));
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  const data = (await f.owner.get("/subscription").expect(200)).body.data;
  assert.equal(data.rows[0].amount, "25000.5");
  assert.equal(data.rows[0].notes, undefined);
  assert.ok(data.remainingDays > 50);
  await f.owner
    .get("/subscription/payments/" + p.id + "/receipt")
    .expect("Content-Type", /pdf/)
    .expect(200);
  const other = await confirmSubscription(f.platform, f.otherCompanyId);
  await f.owner.get("/subscription/payments/" + other.payment.id + "/receipt").expect(404);
  const renewal = await confirmSubscription(f.platform, f.companyId);
  const cancel = { expectedVersion: 2, reason: "External reversal" };
  await f.platform.post(endpoint + "/reverse", cancel).expect(409);
  await f.platform.post(url + "/" + renewal.payment.id + "/reverse", cancel).expect(200);
  await f.platform.post(endpoint + "/reverse", cancel).expect(200);
  await f.owner.get("/projects").expect(403);
  await f.engineer.get("/projects").expect(403);
  assert.equal((await f.owner.get("/subscription").expect(200)).body.data.subscriptionStatus, "EXPIRED");
  assert.equal((await f.platform.get(url + "?companyId=" + f.companyId).expect(200)).body.data.revenue, "0");
  await confirmSubscription(f.platform, f.companyId);
  await f.owner.get("/projects").expect(200);
});
test("Billing | registration waits for payment, retry works after missing email configuration", async () => {
  const { platform } = await fixture();
  const email = randomUUID() + "@jenga.test";
  const { companyId } = (
    await platform
      .post("/platform/companies", { email, name: "Test Company", slug: "new-" + randomUUID() })
      .expect(200)
  ).body.data;
  assert.equal(await db.invite.count({ where: { companyId } }), 0);
  const retry = "/platform/companies/" + companyId + "/owner-invite";
  await platform.post(retry).expect(403);
  const result = await confirmSubscription(platform, companyId);
  assert.equal(result.deliveryStatus, "CONFIG_ERROR");
  assert.equal(result.payment.status, "VERIFIED");
  await platform.post(retry).expect(200);
  assert.equal(await db.invite.count({ where: { companyId, revokedAt: null } }), 1);
  assert.equal(await db.subscriptionPayment.count({ where: { companyId, status: "VERIFIED" } }), 1);
});
