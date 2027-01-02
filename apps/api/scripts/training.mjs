import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { once } from "node:events";
import express from "express";
import bcrypt from "bcryptjs";
import { origin, training, databaseUrl } from "../src/env.ts";
import { loginFile } from "../../../scripts/training-db.mjs";
import { sample, actors } from "../src/sample.ts";
import { trainingActivity } from "../src/trainingActivity.ts";
import { seedFinance } from "../activity.ts";

if (!training || new URL(databaseUrl()).pathname !== "/jengapro_demo") throw Error("Training only");
const { db } = await import("../src/db.ts");

async function provision() {
  const populated = await db.company.count();
  if (populated) {
    const existing = await db.company.findUnique({ where: { slug: "jenga-demo" } });
    if (
      !existing ||
      !existsSync(loginFile) ||
      !(await db.auditLog.count({ where: { companyId: existing.id, action: "demo.training" } }))
    )
      throw Error("Existing database is not an initialized practice environment. No changes made.");
    console.log("Practice already initialized. Preserved changes, history and account passwords.");
    return;
  }
  if (await db.user.count()) throw Error("Cannot seed a database with existing users.");
  if (!existsSync(loginFile)) {
    const entries = actors.map((key) => [key + "@jenga.test", randomBytes(21).toString("base64url")]);
    writeFileSync(loginFile, JSON.stringify(Object.fromEntries(entries), null, 2), {
      flag: "wx",
      mode: 0o600,
    });
  }
  const passwords = JSON.parse(readFileSync(loginFile, "utf8"));
  const hashes = {};
  for (const actor of actors) {
    const key = passwords[actor + "@jenga.test"];
    if (typeof key !== "string" || key.length < 24) throw Error("Check existing local training accounts.");
    hashes[actor] = await bcrypt.hash(key, 12);
  }
  await db.$transaction(
    async (tx) => {
      const fixture = await sample(tx, "", hashes);
      await seedFinance(tx, fixture.companyId);
      await trainingActivity(tx, fixture);
    },
    { timeout: 60000 },
  );
  console.log("Fictional data committed to jengapro_demo.");
}

async function verify() {
  const org = await db.company.findUniqueOrThrow({ where: { slug: "jenga-demo" } });
  const project = await db.project.findFirstOrThrow({ where: { companyId: org.id, code: "JP-001" } });
  const scope = { companyId: org.id, projectId: project.id };
  const counts = {};
  for (const table of [
    "task",
    "milestone",
    "dailyReport",
    "expense",
    "funding",
    "movement",
    "materialRequest",
    "procurementRequest",
    "supplierQuote",
    "attachment",
  ])
    counts[table] = await db[table].count({ where: scope });
  if (Object.values(counts).some((n) => n === 0)) throw Error("Missing synthetic records");
  console.log(
    "Local practice verification",
    JSON.stringify({
      companies: await db.company.count(),
      users: await db.user.count(),
      projects: await db.project.count(),
      ...counts,
    }),
  );
}

async function serve(action) {
  const { app } = await import("../src/app.ts");
  const web = express();
  const out = resolve("../../.local/training-web/out");
  web.disable("x-powered-by");
  web.use((req, res, next) => {
    if (req.headers.host !== "127.0.0.1:3100") return res.sendStatus(403);
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Frame-Options", "DENY");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    if (req.path.startsWith("/api/") || req.path === "/healthz") return app(req, res, next);
    next();
  });
  web.use(express.static(out, { redirect: false }));
  web.get("/{*page}", (_req, res) => res.sendFile("index.html", { root: out }));
  const server = web.listen(3100, "127.0.0.1");
  await once(server, "listening");
  console.log("Local training only", origin + "/login");
  if (action === "test") {
    try {
      const { checkTraining } = await import("../../../scripts/check-training.mjs");
      await checkTraining(origin, loginFile, db);
    } finally {
      server.close();
      server.closeIdleConnections();
    }
  } else {
    process.once("SIGINT", () => server.close());
    process.once("SIGTERM", () => server.close());
    await once(server, "close");
  }
}
try {
  const action = process.argv[2];
  if (action === "setup") await provision();
  await verify();
  if (action === "test" || action === "start") await serve(action);
} catch (error) {
  const code = /^P\d{4}$|^EADDRINUSE$/.test(error.code) ? error.code : error.name;
  const frame = error.stack
    ?.split("\n")
    .find((line) => line.includes("file:///") && !line.includes("node_modules"));
  console.error("Training stopped safely.", code, frame?.match(/[\w.-]+\.(?:mjs|ts):\d+/)?.[0] ?? "");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
