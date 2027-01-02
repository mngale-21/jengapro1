import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Deployment must be an explicit process-level choice, never inferred from a local file.
export const publicLogin = process.env.JENGAPRO_TARGET === "public";
export const preview = process.env.JENGAPRO_TARGET === "preview";
export const hosted = publicLogin || preview;
export const training = process.env.JENGAPRO_TARGET === "training";
if (!training && !hosted && process.env.RENDER !== "true" && process.env.NODE_ENV !== "production") {
  const env = resolve(process.cwd(), ".env");
  if (existsSync(env)) process.loadEnvFile(env);
}
export const testing = process.env.NODE_ENV === "test";
export const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";

const worker =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/;
function checkHosted() {
  if (publicLogin && origin !== "https://jengapro-preview.evodi.workers.dev")
    throw Error("Public login requires the configured JengaPro Worker.");
  if (!worker.test(origin) || process.env.APP_URL !== origin)
    throw Error("APP_ORIGIN and APP_URL must match the HTTPS Workers origin.");
  const { SESSION_SECRET, ORIGIN_SECRET } = process.env;
  const valid = (value?: string) => !!value && /^[!-~]{32,}$/.test(value) && new Set(value).size >= 10;
  if (!valid(SESSION_SECRET) || !valid(ORIGIN_SECRET) || SESSION_SECRET === ORIGIN_SECRET)
    throw Error("Set distinct random SESSION_SECRET and ORIGIN_SECRET values of at least 32 characters.");
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw Error("TLS certificate validation must remain enabled.");
}

function parseUrl(raw: string) {
  try {
    return new URL(raw);
  } catch {
    // The native URL error includes the supplied credentials.
    throw Error("Invalid PostgreSQL connection URL.");
  }
}

function neon(raw: string) {
  const url = parseUrl(raw);
  const host = /^ep-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:[a-z0-9-]+\.)+(?:aws|azure)\.neon\.tech$/;
  if (
    url.protocol !== "postgresql:" ||
    !url.username ||
    !url.password ||
    !host.test(url.hostname) ||
    (url.port && url.port !== "5432") ||
    url.pathname !== (publicLogin ? "/jengapro_production" : "/jengapro_preview") ||
    url.hash ||
    !/^\?sslmode=verify-full(?:&channel_binding=require)?$/.test(url.search) ||
    raw !== url.href ||
    /%(?![\da-f]{2})/i.test(raw)
  )
    throw Error("Refusing access outside the verified Neon database for this target.");
  return url.hostname;
}

// In local P0, reject a remote server, an unexpected database, and schema overrides.
export function databaseUrl(migrating = false) {
  const target = process.env.JENGAPRO_TARGET;
  if (training) {
    const raw = process.env[migrating ? "MIGRATION_URL" : "DATABASE_URL"] ?? "";
    const user = migrating ? "jp_demo_owner" : "jp_demo";
    const url = parseUrl(raw);
    if (
      process.env.NODE_ENV !== "development" ||
      process.env.RENDER ||
      process.env.STORAGE_DRIVER !== "local" ||
      origin !== "http://127.0.0.1:3100" ||
      url.protocol !== "postgresql:" ||
      url.host !== "127.0.0.1:55432" ||
      url.pathname !== "/jengapro_demo" ||
      url.username !== user ||
      !/^[a-f0-9]{64}$/.test(url.password) ||
      url.hash ||
      url.search ||
      raw !== url.href
    )
      throw Error("Training requires the isolated local demo database.");
    return raw;
  }
  if (
    (hosted && process.env.NODE_ENV !== "production") ||
    (!hosted && (process.env.RENDER === "true" || (target && target !== "local")))
  )
    throw Error("Invalid JengaPro deployment target or NODE_ENV.");
  if (hosted) {
    checkHosted();
    const { DATABASE_URL, MIGRATION_URL } = process.env;
    if (!DATABASE_URL) throw Error("Missing DATABASE_URL.");
    const endpoint = neon(DATABASE_URL).replace(/-pooler\./, ".");
    if (MIGRATION_URL !== undefined && (neon(MIGRATION_URL) !== endpoint || endpoint.includes("-pooler.")))
      throw Error("MIGRATION_URL must use the same direct Neon endpoint.");
    if (!migrating) return DATABASE_URL;
    if (!MIGRATION_URL) throw Error("Missing MIGRATION_URL.");
    return MIGRATION_URL;
  }
  const key = (testing ? "TEST_" : "") + (migrating ? "MIGRATION_URL" : "DATABASE_URL");
  const raw = process.env[key];
  if (!raw) throw new Error("Missing " + key + ". Run npm run db:setup first.");
  const url = parseUrl(raw);
  if (
    url.protocol !== "postgresql:" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.pathname !== (testing ? "/jengapro_test" : "/jengapro") ||
    url.search ||
    url.hash
  ) {
    throw new Error("Refusing access outside the configured local JengaPro database.");
  }
  return raw;
}
