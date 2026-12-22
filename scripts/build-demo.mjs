import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
const dir = resolve(".local/jengapro-demo");
const interest = process.env.JENGAPRO_INTEREST_URL || "";
if (interest) {
  const u = new URL(interest);
  if (
    (u.protocol !== "https:" &&
      !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) ||
    u.username ||
    u.password ||
    u.searchParams.get("interest") !== "jengapro"
  )
    throw Error("Invalid portfolio enquiry URL");
}
mkdirSync(dir + "/app/demo", { recursive: true });
for (const file of [
  "package.json",
  "tsconfig.json",
  "postcss.config.mjs",
  "app/layout.tsx",
  "app/globals.css",
  "app/shared.tsx",
  "app/client.ts",
  "app/demo/sample.ts",
  "app/demo/Explorer.tsx",
])
  copyFileSync("apps/web/" + file, dir + "/" + file);
writeFileSync(dir + "/app/page.tsx", 'export {default} from "./demo/Explorer";');
writeFileSync(
  dir + "/next.config.mjs",
  'export default {output:"export",poweredByHeader:false,experimental:{cpus:1}};',
);
const result = spawnSync(
  process.execPath,
  [resolve("node_modules/next/dist/bin/next"), "build", "--webpack"],
  {
    cwd: dir,
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_INTEREST_URL: interest,
    },
  },
);
if (result.status !== 0) process.exit(result.status || 1);
writeFileSync(
  dir + "/out/_headers",
  "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n",
);
