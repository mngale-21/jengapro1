// Copy the synthetic test DB into a NEW, randomly named database in the local sandbox.
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { dirname, resolve, join } from "node:path";
import assert from "node:assert/strict";
const { Client } = createRequire(new URL("../apps/api/package.json", import.meta.url))("pg");
const { admin } = JSON.parse(readFileSync(".local/cluster.json", "utf8"));
const bin = process.env.PG_BIN || (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
const opts = { host: "127.0.0.1", port: 55432, user: "jp_local", password: admin };
const source = new Client({ ...opts, database: "jengapro_test" });
const name = "jp_restore_" + randomBytes(6).toString("hex");
const backup = resolve(".local", name + ".dump");
const objects = resolve(".local", name + "-objects");
const recovered = resolve(".local", name + "-recovered");
const restored = new Client({ ...opts, database: name });
function run(tool, params) {
  const p = spawnSync(join(bin, tool), ["-h", opts.host, "-p", "55432", "-U", opts.user, "-w", ...params], {
    env: { ...process.env, PGPASSWORD: admin },
    stdio: "inherit",
    windowsHide: true,
  });
  if (p.error || p.status !== 0) throw Error(tool + " failed");
}
async function verify(client) {
  const result = await client.query(
    'SELECT (SELECT count(*) FROM "Company") companies, (SELECT count(*) FROM "Membership") members, (SELECT count(*) FROM "Project") projects, (SELECT count(*) FROM "AuditLog") audit, (SELECT sum(amount) FROM "FinanceEvent") ledger, (SELECT sum("onHand") FROM "StockBalance") inventory',
  );
  return result.rows[0];
}
async function manifest(client) {
  return (
    await client.query(
      'SELECT id, "companyId", "projectId", "objectKey", bytes, checksum, state FROM "Attachment" ORDER BY id',
    )
  ).rows;
}
// Reconstruct keys only from PostgreSQL UUID columns. Never follow a stored
// path or a link out of the test storage directory.
function readChecked(root, row) {
  const key = [row.companyId, row.projectId, row.id].join("/");
  assert.equal(row.objectKey, key, "Unexpected attachment key");
  const path = join(root, key);
  assert.equal(realpathSync(path), path, "Unexpected attachment location");
  const bytes = readFileSync(path);
  assert.equal(bytes.length, row.bytes, "Attachment length mismatch");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), row.checksum, "Attachment digest mismatch");
  return bytes;
}
function copyObjects(rows, from, to) {
  mkdirSync(to, { mode: 0o700 });
  for (const row of rows) {
    const bytes = readChecked(from, row);
    const path = join(to, row.objectKey);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
  }
}
try {
  await source.connect();
  const path = (await source.query("SHOW data_directory")).rows[0].data_directory;
  assert.equal(realpathSync(path), realpathSync(".local/pgdata"));
  const before = await verify(source);
  assert.ok(Number(before.companies) >= 2);
  const files = await manifest(source);
  assert.ok(
    files.some((row) => row.state === "READY"),
    "Run npm test to create synthetic attachments first",
  );
  run("pg_dump", ["--format=custom", "--file", backup, "jengapro_test"]);
  copyObjects(files, resolve("apps/api/uploads/test"), objects);
  await source.query("CREATE DATABASE " + name);
  await source.query("REVOKE CONNECT ON DATABASE " + name + " FROM PUBLIC");
  run("pg_restore", ["--exit-on-error", "-d", name, backup]);
  await restored.connect();
  assert.deepEqual(await verify(restored), before);
  const restoredFiles = await manifest(restored);
  assert.deepEqual(restoredFiles, files, "Attachment metadata mismatch");
  copyObjects(restoredFiles, objects, recovered);
  for (const row of restoredFiles) readChecked(recovered, row);
  console.log("PASS restored private test files verified by length and SHA-256:", restoredFiles.length);
  console.log(
    "PASS synthetic backup restored, company, membership, project and audit counts plus finance and stock sums match.",
  );
  console.log("Separate verification database and ignored dump retained:", name);
} finally {
  await source.end();
  await restored.end();
}
