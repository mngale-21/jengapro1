import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { dirname, resolve } from "node:path";
const manifest = require.resolve("prisma/package.json");
const cli = resolve(dirname(manifest), require(manifest).bin.prisma);
const mode = process.argv[2];
if (
  mode !== "generate" &&
  (process.env.RENDER ||
    process.env.NODE_ENV === "production" ||
    (process.env.JENGAPRO_TARGET && process.env.JENGAPRO_TARGET !== "local"))
) {
  throw Error("Local database commands are disabled outside development and tests.");
}
function run(args, test = false) {
  const p = spawnSync(process.execPath, args, {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, NODE_ENV: test ? "test" : "development" },
  });
  if (p.error) throw p.error;
  if (p.status !== 0) process.exit(p.status ?? 1);
}
if (mode === "generate" || mode === "migrate") run([cli, "generate"]);
if (mode === "local") {
  const { databaseUrl, testing } = await import("../src/env.ts");
  const target = new URL(databaseUrl());
  const migration = new URL(databaseUrl(true));
  if (
    testing ||
    process.env.NODE_ENV === "production" ||
    target.port !== "5432" ||
    target.host !== migration.host
  )
    throw Error("Expected the same local JengaPro server on port 5432 for runtime and migrations.");
  run([cli, "validate"]);
  run([cli, "migrate", "deploy"]);
  run([cli, "generate"]);
}
if (mode === "migrate") {
  run([cli, "migrate", "deploy"]);
  run([cli, "migrate", "deploy"], true);
}
if (mode === "seed") {
  run(["seed.ts"]);
  run(["seed.ts"], true);
}
