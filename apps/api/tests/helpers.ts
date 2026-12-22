import { randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { db } from "../src/db.ts";
import { sample, actors, type Actor } from "../src/sample.ts";
import { app } from "../src/app.ts";
import { openSession } from "../src/auth.ts";
import { cookieName } from "../src/core.ts";
import { origin, testing } from "../src/env.ts";
import bcrypt from "bcryptjs";
export { db };

export function client(
  info: { userId: string; membershipId: string; email: string },
  raw: string,
  csrf: string,
) {
  const headers = { Cookie: cookieName + "=" + raw, Origin: origin, "X-CSRF-Token": csrf };
  return {
    ...info,
    headers,
    get: (path: string) =>
      request(app)
        .get("/api/v1" + path)
        .set(headers),
    post: (path: string, body: object = {}, key: string = randomUUID()) =>
      request(app)
        .post("/api/v1" + path)
        .set(headers)
        .set("Idempotency-Key", key)
        .send(body),
    patch: (path: string, body: object = {}, key: string = randomUUID()) =>
      request(app)
        .patch("/api/v1" + path)
        .set(headers)
        .set("Idempotency-Key", key)
        .send(body),
    upload: (
      path: string,
      fields: Record<string, string>,
      bytes: Buffer,
      filename: string,
      key: string = randomUUID(),
    ) =>
      request(app)
        .post("/api/v1" + path)
        .set(headers)
        .set("Idempotency-Key", key)
        .field(fields)
        .attach("file", bytes, filename),
  };
}
export async function confirmSubscription(platform: ReturnType<typeof client>, companyId: string) {
  const {
    body: { data },
  } = await platform
    .post("/platform/payments", {
      companyId,
      plan: "Standard",
      amount: "15000",
      method: "CASH",
      reference: randomUUID(),
      paymentDate: new Date().toISOString().slice(0, 10),
      durationMonths: 1,
    })
    .expect(200);
  return (
    await platform.post("/platform/payments/" + data.id + "/confirm", { expectedVersion: 1 }).expect(200)
  ).body.data;
}
export async function fixture() {
  if (!testing) throw Error("Fixtures require NODE_ENV=test");
  const password = randomBytes(15).toString("hex");
  const hash = await bcrypt.hash(password, 10);
  const hashes = Object.fromEntries(actors.map((k) => [k, hash])) as Record<Actor, string>;
  return db.$transaction(
    async (tx) => {
      const f = await sample(tx, "-" + randomUUID().slice(0, 12), hashes);
      const clients = {} as Record<Actor, ReturnType<typeof client>>;
      for (const a of actors) {
        const m = f.members[a];
        const { raw, data } = await openSession(tx, m.userId, m.companyId);
        clients[a] = client(m, raw, data.csrfToken);
      }
      return { ...f, ...clients, password };
    },
    { timeout: 30000 },
  );
}
