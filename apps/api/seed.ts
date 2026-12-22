import { demoActivity } from "./activity.ts";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { db } from "./src/db.ts";
import { testing } from "./src/env.ts";
import { sample, actors, type Actor } from "./src/sample.ts";
try {
  if (process.env.NODE_ENV === "production") throw Error("Local demos only.");
  if (await db.company.count({ where: { slug: "jenga-demo" } })) {
    const path = testing ? "../../.local/test-demo.json" : "../../.local/demo.json";
    const email = "procurement@jenga.test";
    const company = await db.company.findFirst({
      where: { slug: "jenga-demo", name: { startsWith: "Bahari Construction" } },
    });
    const project =
      company && (await db.project.findFirst({ where: { code: "JP-001", companyId: company.id } }));
    if (project && existsSync(path) && !(await db.user.findUnique({ where: { email } }))) {
      const data = JSON.parse(readFileSync(path, "utf8"));
      if (!data["owner@jenga.test"] || data[email])
        throw Error("Check demo account file before adding procurement");
      data[email] = randomBytes(18).toString("base64url");
      const passwordHash = await bcrypt.hash(data[email], 12);
      await db.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { email, name: "Demo procurement", passwordHash } });
        const companyId = project.companyId;
        const member = await tx.membership.create({
          data: { companyId, userId: user.id, role: "PROCUREMENT_OFFICER" },
        });
        await tx.assignment.create({ data: { companyId, membershipId: member.id, projectId: project.id } });
        writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 });
      });
    }
    console.log("Demo exists. Existing users and passwords were preserved.");
  } else {
    const path = testing ? "../../.local/test-demo.json" : "../../.local/demo.json";
    if (existsSync(path)) throw Error("Credentials already exist. Refusing to replace them.");
    const passwords = {} as Record<Actor, string>,
      hashes = {} as Record<Actor, string>;
    for (const key of actors) {
      passwords[key] = randomBytes(18).toString("base64url");
      hashes[key] = await bcrypt.hash(passwords[key], 12);
    }
    await db.$transaction(async (tx) => {
      const f = await sample(tx, "", hashes);
      const entries = actors.map((key) => [f.members[key].email, passwords[key]]);
      mkdirSync("../../.local", { recursive: true, mode: 0o700 });
      writeFileSync(path, JSON.stringify(Object.fromEntries(entries), null, 2), { flag: "wx", mode: 0o600 });
    });
    console.log("Two synthetic companies created. Open the ignored " + path + " privately.");
  }
  await demoActivity();
} finally {
  await db.$disconnect();
}
