import { writeFileSync } from "node:fs";
import { auth } from "../src/auth.ts";
import {billing} from "../src/billing.ts";
import { admin } from "../src/admin.ts";
import { operations } from "../src/operations.ts";
import { inventory } from "../src/inventory.ts";
import { tasksRouter } from "../src/tasks.ts";
import { messages } from "../src/messages.ts";
import { procurement } from "../src/procurement.ts";
import { projects } from "../src/projects.ts";
import { attachments } from "../src/attachments.ts";
import { reports } from "../src/reports.ts";

const paths = {};
const schema = { type: "object" };
const content = (body) => ({ "application/json": { schema: body } });
const param = (name, where, required, kind = { type: "string" }) => ({
  name,
  in: where,
  required,
  schema: kind,
});
function register(method, relative) {
  const path = relative.replace(/:(\w+)/g, "{$1}");
  const isPublic = [
    "/healthz",
    "/api/v1/auth/login",
    "/api/v1/auth/invites/accept",
    "/api/v1/auth/reset/request",
    "/api/v1/auth/reset/confirm",
  ].includes(path);
  const write = method !== "get";
  const parameters = Array.from(path.matchAll(/{(\w+)}/g), ([, name]) => param(name, "path", true));
  if (write) parameters.push(param("Origin", "header", true));
  if (write && !isPublic) {
    parameters.push(param("X-CSRF-Token", "header", true));
    if (!path.includes("/auth/") && !path.includes("/platform/") && !path.endsWith("/export"))
      parameters.push(param("Idempotency-Key", "header", true));
  }
  if (
    path.includes("/reports/") ||
    (!write &&
      /^\/api\/v1\/(expenses|funding|finance\/summary|daily-reports|dashboard|transfers|inventory\/(movements|balances))$/.test(
        path,
      ))
  )
    parameters.push(param("projectId", "query", true, { type: "string", format: "uuid" }));
  if (path.includes("/reports/"))
    parameters.push(
      param("lang", "query", false, { enum: ["en", "sw"] }),
      param("from", "query", false, { type: "string", format: "date" }),
      param("to", "query", false, { type: "string", format: "date" }),
    );
  const media = {
    "application/pdf": {},
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {},
  };
  if (path.endsWith("/export")) parameters.push(param("format", "query", true, { enum: ["pdf", "xlsx"] }));
  const data = path.endsWith("/export")
    ? media
    : path.endsWith("/download")
      ? { "image/png": {}, "image/jpeg": {}, "application/pdf": {} }
      : content({ $ref: "#/components/schemas/Success" });
  const body = path.endsWith("/attachments")
    ? {
        "multipart/form-data": {
          schema: {
            type: "object",
            required: ["file", "projectId", "kind"],
            properties: {
              file: { type: "string", format: "binary" },
              projectId: { type: "string", format: "uuid" },
              siteId: { type: "string", format: "uuid" },
              kind: { enum: ["EXPENSE", "FUNDING", "MOVEMENT", "REPORT"] },
            },
          },
        },
      }
    : content(
        path.endsWith("/login")
          ? {
              type: "object",
              properties: {
                email: { type: "string", format: "email" },
                password: { type: "string", format: "password" },
              },
              required: ["email", "password"],
            }
          : schema,
      );
  paths[path] ??= {};
  paths[path][method] = {
    security: isPublic ? [] : [{ session: [] }],
    parameters,
    ...(write && { requestBody: { content: body } }),
    responses: {
      200: { description: "Success", content: data },
      default: {
        description:
          "400 validation, 401 authentication, 403 permission, 404 missing or outside scope, 409 conflict, 413 size, 422 export limits, 429 rate limit",
        content: content({ $ref: "#/components/schemas/Error" }),
      },
    },
  };
}
register("get", "/healthz");
for (const router of [auth, admin,billing, projects, tasksRouter, procurement, messages, attachments, operations, inventory, reports]) {
  for (const layer of router.stack) {
    if (!layer.route) continue;
    for (const path of [layer.route.path].flat()) {
      for (const method of Object.keys(layer.route.methods))
        register(method, "/api/v1" + (router === auth ? "/auth" : "") + path);
    }
  }
}
const doc = {
  openapi: "3.1.0",
  info: {
    title: "JengaPro local REST API",
    version: "1.0.0",
    description:
      "Wire envelopes and route index. Monetary and quantity values use decimal strings. See the matching Zod inputs in apps/api/src for field-level command schemas.",
  },
  servers: [{ url: "http://localhost:3000" }],
  paths,
  components: {
    securitySchemes: { session: { type: "apiKey", in: "cookie", name: "jp_session" } },
    schemas: {
      Success: { type: "object", required: ["data", "meta"], properties: { data: {}, meta: schema } },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message", "requestId", "fieldErrors"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              requestId: { type: "string" },
              fieldErrors: schema,
            },
          },
        },
      },
    },
  },
};
writeFileSync("../../docs/openapi.json", JSON.stringify(doc, null, 2) + "\n");
console.log("OpenAPI paths:", Object.keys(paths).length);
