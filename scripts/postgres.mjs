// Project-owned loopback-only cluster. Never uses the system PostgreSQL service.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const { Client } = createRequire(new URL("../apps/api/package.json", import.meta.url))("pg");
const bin =
  process.env.PG_BIN || (process.platform === "win32" ? "C:\\Program Files\\PostgreSQL\\18\\bin" : "");
const dir = path.resolve(".local");
const data = path.join(dir, "pgdata");
const key = path.join(dir, "cluster.json");
const port = 55432;
const host = "127.0.0.1";
const secret = () => randomBytes(36).toString("hex");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!fs.existsSync(key)) {
  if (fs.existsSync(data) || fs.existsSync("apps/api/.env"))
    throw Error("Existing data or .env found. Refusing to overwrite.");
  fs.writeFileSync(
    key,
    JSON.stringify({ admin: secret(), dev: secret(), test: secret(), owner: secret(), csrf: secret() }),
    { flag: "wx", mode: 0o600 },
  );
}
const cfg = JSON.parse(fs.readFileSync(key, "utf8"));
function run(exe, args, opts = {}) {
  const p = spawnSync(path.join(bin, exe), args, { windowsHide: true, encoding: "utf8", ...opts });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error(p.stderr || p.stdout || exe + " failed");
}
if (!fs.existsSync(path.join(data, "PG_VERSION"))) {
  const pw = path.join(dir, ".pg-init");
  if (!fs.existsSync(pw)) fs.writeFileSync(pw, cfg.admin + "\n", { flag: "wx", mode: 0o600 });
  run("initdb", [
    "-D",
    data,
    "-U",
    "jp_local",
    "-E",
    "UTF8",
    "--locale=C",
    "--auth=scram-sha-256",
    "--pwfile=" + pw,
  ]);
}
// A stale postmaster.pid can survive an interrupted Windows session.
// Let PostgreSQL check its own lock and perform normal startup recovery.
const status = spawnSync(path.join(bin, "pg_ctl"), ["-D", data, "status"], {
  windowsHide: true,
  stdio: "ignore",
});
if (status.error) throw status.error;
if (status.status === 3) {
  run(
    "pg_ctl",
    ["-D", data, "-l", path.join(dir, "postgres.log"), "-o", "-h 127.0.0.1 -p " + port, "-w", "start"],
    { stdio: "ignore" },
  );
} else if (status.status !== 0) throw Error("Could not determine local PostgreSQL status.");
const admin = { host, port, user: "jp_local", password: cfg.admin, database: "postgres" };
const client = new Client(admin);
await client.connect();
try {
  const actual = (await client.query("show data_directory")).rows[0].data_directory;
  if (fs.realpathSync(actual) !== fs.realpathSync(data)) throw Error("Unexpected PostgreSQL cluster");
  let env =
    "APP_ORIGIN=http://localhost:3000\nPORT=4000\nSTORAGE_DRIVER=local\nSESSION_SECRET=" + cfg.csrf + "\n";
  for (const [role, password] of [
    ["jp_owner", cfg.owner],
    ["jp_dev", cfg.dev],
    ["jp_test", cfg.test],
  ]) {
    if (!(await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role])).rowCount)
      await client.query("CREATE ROLE " + role + " LOGIN PASSWORD " + client.escapeLiteral(password));
  }
  for (const test of [false, true]) {
    const name = test ? "jengapro_test" : "jengapro",
      role = test ? "jp_test" : "jp_dev",
      prefix = test ? "TEST_" : "";
    if (!(await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount)
      await client.query("CREATE DATABASE " + name + " OWNER jp_owner");
    const conn = new Client({ ...admin, database: name });
    await conn.connect();
    await conn.query(
      "REVOKE CONNECT ON DATABASE " +
        name +
        " FROM PUBLIC; GRANT CONNECT ON DATABASE " +
        name +
        " TO " +
        role,
    );
    await conn.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE jp_owner IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO " +
        role,
    );
    await conn.end();
    env +=
      prefix + "MIGRATION_URL=postgresql://jp_owner:" + cfg.owner + "@127.0.0.1:" + port + "/" + name + "\n";
    env +=
      prefix +
      "DATABASE_URL=postgresql://" +
      role +
      ":" +
      (test ? cfg.test : cfg.dev) +
      "@127.0.0.1:" +
      port +
      "/" +
      name +
      "\n";
    console.log("Ready:", name, "127.0.0.1:" + port);
  }
  if (!fs.existsSync("apps/api/.env")) fs.writeFileSync("apps/api/.env", env, { flag: "wx", mode: 0o600 });
} finally {
  await client.end();
}
