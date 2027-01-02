import { defineConfig } from "prisma/config";
import { databaseUrl, hosted } from "./src/env.ts";

function migrationUrl() {
  const url = databaseUrl(true);
  // The Prisma native migration engine specifies certificate checks separately.
  return hosted ? url.replace("?sslmode=verify-full", "?sslmode=require&sslaccept=strict") : url;
}

export default defineConfig({
  schema: "prisma",
  migrations: { path: "prisma/migrations" },
  datasource: process.argv[2] === "generate" ? undefined : { url: migrationUrl() },
});
