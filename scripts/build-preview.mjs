import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Build an independent export. Never place .env, uploads or the API in the asset directory.
const root = fileURLToPath(new URL("../", import.meta.url));
const web = resolve(root, "apps/web");
const stage = resolve(root, ".local/preview-web");
mkdirSync(resolve(stage, "app"), { recursive: true });
for (const name of ["package.json", "tsconfig.json", "postcss.config.mjs"]) {
  copyFileSync(resolve(web, name), resolve(stage, name));
}
for (const entry of readdirSync(resolve(web, "app"), { withFileTypes: true })) {
  if (entry.isFile() && /\.(ts|tsx|css|svg)$/.test(entry.name)) {
    copyFileSync(resolve(web, "app", entry.name), resolve(stage, "app", entry.name));
  }
}
// The existing optional catch-all only renders Workspace. On Workers every navigation
// falls back to the same index, with the original browser pathname intact.
const shell = readFileSync(resolve(web, "app/[[...path]]/page.tsx"), "utf8");
if (!shell.includes('from "../Workspace"')) throw Error("Review the updated Next.js app shell.");
writeFileSync(resolve(stage, "app/page.tsx"), shell.replace('from "../Workspace"', 'from "./Workspace"'));
writeFileSync(
  resolve(stage, "next.config.mjs"),
  `
export default {
  output:"export",
  transpilePackages:["@jengapro/contracts"],
  poweredByHeader:false,
  experimental:{cpus:1},
  devIndicators:false
};
`,
);
const result = spawnSync(
  process.execPath,
  [resolve(root, "node_modules/next/dist/bin/next"), "build", "--webpack"],
  {
    cwd: stage,
    windowsHide: true,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_PREVIEW: "1" },
  },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const html = readFileSync(resolve(stage, "out/index.html"), "utf8");
if (
  !html.includes("JengaPro") ||
  !html.includes("/_next/static/") ||
  !existsSync(resolve(stage, "out/_next/static"))
)
  throw Error("Incomplete preview export");
console.log("Verified Next.js preview assets.");
