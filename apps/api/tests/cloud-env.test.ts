import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import test from "node:test";

const origin = "https://jengapro-preview.evodi.workers.dev";
const direct =
  "postgresql://demo:sample@ep-blue-sun-123.eu-west-1.aws.neon.tech/jengapro_preview?sslmode=verify-full";
const pooled = direct.replace("123.", "123-pooler.");
const config = {
  NODE_ENV: "production",
  JENGAPRO_TARGET: "preview",
  APP_ORIGIN: origin,
  APP_URL: origin,
  SESSION_SECRET: randomBytes(32).toString("hex"),
  ORIGIN_SECRET: randomBytes(32).toString("hex"),
  DATABASE_URL: pooled,
  MIGRATION_URL: direct,
};

// Empty process environment keeps developer secrets and local databases out of these probes.
function probe(overrides: Record<string, string | undefined>, migrating = false) {
  const path = new URL("../src/env.ts", import.meta.url);
  const script = `import { databaseUrl } from "${path.href}"; databaseUrl(${migrating});`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    env: { SystemRoot: process.env.SystemRoot, ...config, ...overrides },
    encoding: "utf8",
    windowsHide: true,
  });
  if (run.error) throw run.error;
  assert.doesNotMatch(run.stderr, /demo:sample/);
  return run.status;
}

test("public release requires the single Worker and its own verified Neon database", () => {
  const env = {
    JENGAPRO_TARGET: "public",
    DATABASE_URL: pooled.replace("jengapro_preview", "jengapro_production"),
    MIGRATION_URL: direct.replace("jengapro_preview", "jengapro_production"),
  };
  assert.equal(probe(env, true), 0);
  assert.equal(probe({ ...env, RENDER: "true", MIGRATION_URL: undefined }), 0);
  assert.equal(probe({ ...env, DATABASE_URL: pooled }), 1);
  assert.equal(probe({ ...env, MIGRATION_URL: direct }, true), 1);
  assert.equal(probe({ ...env, JENGAPRO_TARGET: "preview" }), 1);
  const other = origin.replace("evodi", "other");
  assert.equal(probe({ ...env, APP_ORIGIN: other, APP_URL: other }), 1);
});

test("preview permits verified Neon connections and requires a matching direct migration endpoint", () => {
  assert.equal(probe({ RENDER: "true" }), 0);
  assert.equal(probe({ DATABASE_URL: direct, MIGRATION_URL: undefined }), 0);
  assert.equal(probe({ DATABASE_URL: pooled + "&channel_binding=require" }, true), 0);
  for (const MIGRATION_URL of [undefined, pooled, direct.replace("123", "124")])
    assert.equal(probe({ MIGRATION_URL }, true), 1);
});

test("preview refuses unsafe database scope and credentials never appear in validation errors", () => {
  for (const DATABASE_URL of [
    "postgresql://demo:sample@",
    direct.replace("jengapro_preview", "jengapro"),
    direct.replace("neon.tech", "neon.tech.example"),
    direct.replace("verify-full", "disable"),
    direct + "&host=localhost",
    direct + "&sslmode=disable",
  ])
    assert.equal(probe({ DATABASE_URL, MIGRATION_URL: undefined }), 1);
});

test("preview cannot run in test mode or with weak secrets and untrusted browser origins", () => {
  for (const overrides of [
    { NODE_ENV: "test" },
    { JENGAPRO_TARGET: undefined, RENDER: "true" },
    { APP_ORIGIN: origin + ".example", APP_URL: origin + ".example" },
    { APP_URL: origin + "/" },
    { ORIGIN_SECRET: config.SESSION_SECRET },
    { SESSION_SECRET: "a".repeat(32) },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
  ])
    assert.equal(probe(overrides), 1);
});
