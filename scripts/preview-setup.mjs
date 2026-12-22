import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createRequire } from "node:module";

const root = fileURLToPath(new URL("../", import.meta.url));
const api = resolve(root, "apps/api");
const file = resolve(homedir(), ".jengapro-preview.env");
const action = process.argv[2];
function stop(reason) {
  console.error(reason);
  process.exit(1);
}
if (!["init", "check", "migrate", "seed"].includes(action)) stop("Choose init, check, migrate or seed.");
if (process.env.RENDER === "true") stop("Run preview setup from your local computer.");
if (action === "init") {
  if (existsSync(file)) stop("Private preview file already exists. No changes made.");
  const rel = relative(realpathSync(root), realpathSync(homedir()));
  if (!isAbsolute(rel) && !rel.startsWith("..")) stop("Keep private settings outside the repository.");
  const random = () => randomBytes(32).toString("hex");
  writeFileSync(
    file,
    [
      "# Private. Do not commit, sync or share. Use the preview database only.",
      "APP_ORIGIN=",
      "DATABASE_URL=",
      "MIGRATION_URL=",
      "SUPER_ADMIN_EMAIL=",
      "SUPER_ADMIN_PASSWORD=" + randomBytes(24).toString("base64url"),
      "ORIGIN_SECRET=" + random(),
      "SESSION_SECRET=" + random(),
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created .jengapro-preview.env in your home directory. No network requests made.");
  process.exit(0);
}
if (!existsSync(file)) stop("Create your private file with the init command first.");
const input = parseEnv(readFileSync(file, "utf8"));
const keys = [
  "APP_ORIGIN",
  "DATABASE_URL",
  "MIGRATION_URL",
  "SUPER_ADMIN_EMAIL",
  "SUPER_ADMIN_PASSWORD",
  "SESSION_SECRET",
  "ORIGIN_SECRET",
];
for (const key of keys) {
  if (!input[key]) stop("Set " + key + " in the private preview file.");
  process.env[key] = input[key];
}
Object.assign(process.env, { JENGAPRO_TARGET: "preview", NODE_ENV: "production", APP_URL: input.APP_ORIGIN });
try {
  const { databaseUrl } = await import("../apps/api/src/env.ts");
  const { email, newPassword } = await import("@jengapro/contracts");
  const dbSecrets = [databaseUrl(), databaseUrl(true)].map((url) =>
    decodeURIComponent(new URL(url).password),
  );
  if (
    !input.APP_ORIGIN.startsWith("https://jengapro-preview.") ||
    !email.safeParse(input.SUPER_ADMIN_EMAIL).success ||
    !newPassword.safeParse(input.SUPER_ADMIN_PASSWORD).success ||
    [...dbSecrets, input.SESSION_SECRET, input.ORIGIN_SECRET].includes(input.SUPER_ADMIN_PASSWORD)
  ) {
    stop("Check preview origin, admin email and independent password.");
  }
} catch {
  stop("Check the dedicated Neon database URLs, matching endpoint, TLS, Worker origin and preview secrets.");
}
if (action === "check") {
  console.log("Preview configuration is valid locally. No remote connections made.");
  process.exit(0);
}
const require = createRequire(resolve(api, "package.json"));
const cli = resolve(require.resolve("prisma/package.json"), "../build/index.js");
const args = action === "migrate" ? [cli, "migrate", "deploy"] : ["scripts/seed-admin.mjs", "--preview"];
if (action === "migrate") {
  delete process.env.SUPER_ADMIN_PASSWORD;
  delete process.env.SUPER_ADMIN_EMAIL;
}
const result = spawnSync(process.execPath, args, { cwd: api, windowsHide: true, stdio: "inherit" });
process.exit(result.status ?? 1);
